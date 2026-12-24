import net, { type Socket } from 'node:net';
import { decryptRouter } from './auth';
import { queryAll } from './db';

class WordReader {
  private chunks: Buffer[] = [];
  private size = 0;
  private waiters: Array<() => void> = [];
  private closed: Error | null = null;
  private socket: Socket;

  constructor(socket: Socket) {
    this.socket = socket;
    socket.on('data', (chunk: Buffer) => {
      this.chunks.push(Buffer.from(chunk));
      this.size += chunk.length;
      this.wake();
    });
    socket.on('close', () => { this.closed = new Error('Koneksi MikroTik terputus.'); this.wake(); });
    socket.on('error', e => { this.closed = e; this.wake(); });
  }

  private wake() { for (const fn of this.waiters.splice(0)) fn(); }

  async read(n: number, timeout: number): Promise<Buffer> {
    const until = Date.now() + timeout;
    while (this.size < n) {
      if (this.closed) throw this.closed;
      const left = until - Date.now();
      if (left <= 0) throw new Error('Timeout membaca respons MikroTik.');
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Timeout membaca respons MikroTik.')), left);
        this.waiters.push(() => { clearTimeout(timer); resolve(); });
      });
    }
    const out = Buffer.alloc(n);
    let off = 0;
    while (off < n) {
      const chunk = this.chunks[0];
      const take = Math.min(n - off, chunk.length);
      chunk.copy(out, off, 0, take);
      off += take;
      this.size -= take;
      if (take === chunk.length) this.chunks.shift();
      else this.chunks[0] = chunk.subarray(take);
    }
    return out;
  }

  async word(timeout: number): Promise<string> {
    const first = (await this.read(1, timeout))[0];
    let len: number;
    if ((first & 0x80) === 0) len = first;
    else if ((first & 0xc0) === 0x80) len = ((first & 0x3f) << 8) | (await this.read(1, timeout))[0];
    else if ((first & 0xe0) === 0xc0) {
      const b = await this.read(2, timeout); len = ((first & 0x1f) << 16) | (b[0] << 8) | b[1];
    } else if ((first & 0xf0) === 0xe0) {
      const b = await this.read(3, timeout); len = ((first & 0x0f) << 24) | (b[0] << 16) | (b[1] << 8) | b[2];
    } else {
      const b = await this.read(4, timeout); len = (b[0] * 0x1000000) + (b[1] << 16) + (b[2] << 8) + b[3];
    }
    if (len > 4 * 1024 * 1024) throw new Error('Respons MikroTik terlalu besar.');
    return len ? (await this.read(len, timeout)).toString('utf8') : '';
  }
}

function encodeLength(n: number): Buffer {
  if (n < 0x80) return Buffer.from([n]);
  if (n < 0x4000) return Buffer.from([(n >> 8) | 0x80, n & 0xff]);
  if (n < 0x200000) return Buffer.from([(n >> 16) | 0xc0, (n >> 8) & 0xff, n & 0xff]);
  if (n < 0x10000000) return Buffer.from([(n >> 24) | 0xe0, (n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff]);
  return Buffer.from([0xf0, (n >> 24) & 0xff, (n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff]);
}

export class RouterOSClient {
  private socket: Socket | null = null;
  private reader: WordReader | null = null;
  private host: string;
  private port: number;
  private username: string;
  private password: string;
  private timeout: number;
  private tagSeq = 0;
  constructor(host: string, port: number, username: string, password: string, timeout = 5000) {
    this.host = host; this.port = port; this.username = username;
    this.password = password; this.timeout = timeout;
  }

  private async writeWord(word: string) {
    const buf = Buffer.from(word, 'utf8');
    const frame = Buffer.concat([encodeLength(buf.length), buf]);
    await new Promise<void>((resolve, reject) => this.socket!.write(frame, e => e ? reject(e) : resolve()));
  }

  async connect(): Promise<boolean> {
    try {
      this.socket = net.createConnection({ host: this.host, port: this.port });
      this.socket.setNoDelay(true);
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Timeout konek ke MikroTik.')), this.timeout);
        this.socket!.once('connect', () => { clearTimeout(timer); resolve(); });
        this.socket!.once('error', e => { clearTimeout(timer); reject(e); });
      });
      this.reader = new WordReader(this.socket);
      const result = await this.talk(['/login', `=name=${this.username}`, `=password=${this.password}`]);
      const last = result.at(-1) || {};
      if (last.ret || last['!trap'] || last['!fatal']) { this.disconnect(); return false; }
      return true;
    } catch {
      this.disconnect();
      return false;
    }
  }

  disconnect() {
    if (this.socket) { this.socket.destroy(); this.socket = null; this.reader = null; }
  }

  async talk(words: string[]): Promise<Array<Record<string, any>>> {
    if (!this.socket || !this.reader) throw new Error('MikroTik tidak terhubung.');
    // .tag per perintah: kalimat respons membawa tag yang sama, sehingga
    // sisa kalimat perintah lain tidak bisa menggeser pembacaan ini.
    const tag = `gobill-${++this.tagSeq}`;
    const tagged = words.some(w => w.startsWith('.tag=')) ? words : [...words, `.tag=${tag}`];
    for (const w of tagged) await this.writeWord(w);
    await this.writeWord('');
    const rows: Array<Record<string, any>> = [];
    let current: Record<string, any> = {};
    for (;;) {
      const word = await this.reader.word(this.timeout);
      if (!word) {
        // Akhir satu kalimat. PENTING (temuan T4): !trap BUKAN terminal —
        // RouterOS mengirim !trap lalu !done sebagai kalimat terpisah.
        // Berhenti di !trap meninggalkan !done di buffer dan perintah
        // berikutnya membaca hasil kosong/salah. Hanya !done (atau !fatal,
        // koneksi mati) yang mengakhiri respons.
        const sentenceTag = current['.tag'];
        const terminal = !!(current['!done'] || current['!fatal']);
        if (Object.keys(current).length && (sentenceTag === undefined || sentenceTag === tag)) {
          rows.push(current);
        }
        current = {};
        if (terminal && (sentenceTag === undefined || sentenceTag === tag)) return rows;
      } else if (word.startsWith('!')) {
        current[word] = true;
      } else if (word.startsWith('=')) {
        const eq = word.indexOf('=', 1);
        if (eq >= 0) current[word.slice(1, eq)] = word.slice(eq + 1);
      } else if (word.startsWith('.')) {
        const eq = word.indexOf('=');
        if (eq >= 0) current[word.slice(0, eq)] = word.slice(eq + 1);
        else current[word] = true;
      }
    }
  }

  async comm(command: string, params: Record<string, string> = {}, keys?: string[]) {
    const ordered = keys || Object.keys(params).sort();
    const words = [command];
    for (const k of ordered) words.push(k.startsWith('?') || k.startsWith('.') ? `${k}=${params[k] || ''}` : `=${k}=${params[k] || ''}`);
    return this.talk(words);
  }
}

export function routerOS(row: any, timeout = 5000) {
  const r = decryptRouter(row);
  return new RouterOSClient(String(r.ip_address), Number(r.api_port || 8728), String(r.api_username || ''), String(r.api_password || ''), timeout);
}

export function rosTrap(rows: Array<Record<string, any>>) {
  for (const row of rows) if (row['!trap'] || row['!fatal']) return String(row.message || 'Perintah ditolak MikroTik.');
  return '';
}

export async function getPppProfiles() {
  const routers = await queryAll('SELECT * FROM routers ORDER BY id DESC');
  const profiles = new Set<string>();
  const sources: string[] = [];
  let lastError = '';
  for (const row of routers) {
    const client = routerOS(row, 5000);
    try {
      if (!await client.connect()) { lastError = `Gagal konek ke ${row.ip_address}`; continue; }
      const result = await client.comm('/ppp/profile/print');
      const error = rosTrap(result);
      if (error) { lastError = error; continue; }
      let added = 0;
      for (const item of result) if (item.name) { profiles.add(String(item.name)); added++; }
      if (added) sources.push(String(row.lokasi_site || row.ip_address));
    } catch (e: any) { lastError = e?.message || String(e); }
    finally { client.disconnect(); }
  }
  if (!routers.length) lastError = 'Belum ada router yang dikonfigurasi.';
  return { profiles: [...profiles].sort(), source: sources.join(', '), error: lastError || null, routerCount: routers.length };
}

export async function getHotspotUserProfiles() {
  const routers = await queryAll('SELECT * FROM routers ORDER BY id DESC');
  const profiles = new Set<string>();
  const sources: string[] = [];
  let lastError = '';
  for (const row of routers) {
    const client = routerOS(row, 5000);
    try {
      if (!await client.connect()) { lastError = `Gagal konek ke ${row.ip_address}`; continue; }
      const result = await client.comm('/ip/hotspot/user/profile/print');
      const error = rosTrap(result);
      if (error) { lastError = error; continue; }
      let added = 0;
      for (const item of result) if (item.name) { profiles.add(String(item.name)); added++; }
      if (added) sources.push(String(row.lokasi_site || row.ip_address));
    } catch (e: any) { lastError = e?.message || String(e); }
    finally { client.disconnect(); }
  }
  if (!routers.length) lastError = 'Belum ada router yang dikonfigurasi.';
  return { profiles: [...profiles].sort(), source: sources.join(', '), error: lastError || null, routerCount: routers.length };
}
