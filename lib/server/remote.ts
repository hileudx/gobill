import net from 'node:net';
import http from 'node:http';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { queryAll, queryOne } from './db';
import { routerOS, rosTrap } from './routeros';
import type { SessionUser } from './auth';

// Sesi remote: lock 5 menit, diperpanjang tiap request proxy yang sah,
// dengan batas keras 30 menit sejak dimulai. Rule NAT (bila dipakai)
// dimatikan saat release, saat lock kedaluwarsa (timer per lock), dan
// disapu saat server start (orphan akibat restart). Semua state lock
// in-memory: deployment diasumsikan SATU instance (lihat README).
const LOCK_TTL_MS = 5 * 60 * 1000;
const LOCK_MAX_MS = 30 * 60 * 1000;
export const DEFAULT_REMOTE_PORT = 18080;

// Port >=1024 yang tetap ditolak sebagai port remote: layanan dikenal /
// berbahaya yang tidak boleh dibajak dst-nat (WinBox, API MikroTik,
// TR-069 modem, RDP, database, dll). Port <1024 ditolak terpisah.
const BLOCKED_REMOTE_PORTS = new Set([
  1080, 1194, 1701, 1723, 1812, 1813, 2000, 3128, 3306, 3389, 5060,
  5432, 5900, 6379, 7547, 8080, 8443, 8291, 8728, 8729, 10000, 11211, 27017,
]);
export function remotePortError(port: number): string {
  if (!Number.isInteger(port) || port < 1024 || port > 65535)
    return 'Port remote harus bilangan bulat 1024–65535 (port <1024 ditolak, termasuk 22/23/80/443/161). Gunakan misalnya 18080.';
  if (BLOCKED_REMOTE_PORTS.has(port))
    return `Port remote ${port} ditolak karena dipakai layanan dikenal/berbahaya (mis. WinBox/API MikroTik/TR-069/RDP/database). Gunakan port tinggi lain, misalnya 18080.`;
  return '';
}

export type RemoteLock = {
  user: string; username: string; targetIP: string;
  proxyHost: string; proxyPort: number; since: number;
  expiresAt: number; hardDeadline: number;
  state: 'starting' | 'active';
  // Token acak per sesi di path proxy. Perlu karena dokumen modem
  // di-sandbox (origin opaque): cookie sesi SameSite=Strict tidak
  // terkirim pada POST form/AJAX dari dokumen sandbox, jadi otorisasi
  // request lanjutan memakai token ini, bukan cookie. Token hanya
  // berlaku untuk proxy router ini, mati bersama lock (maks 30 menit),
  // dan tidak bisa dipakai memanggil API GoBill lain.
  token: string;
  // Cookie jar sesi modem, disimpan di server per lock. Set-Cookie
  // perangkat TIDAK diteruskan ke browser (bisa menimpa cookie GoBill
  // di origin yang sama); cookie modem hanya dikirim balik ke modem.
  cookies: Map<string, string>;
  // Storage JS modem (local/session) per lock, disinkronkan shim
  // lewat endpoint khusus bertoken; dokumen sandbox opaque-origin
  // tidak punya storage asli dan aksesnya melempar SecurityError.
  storage: { local: Map<string, string>; session: Map<string, string> };
  router?: any; remotePort?: number; natEnabled: boolean;
  timer?: ReturnType<typeof setTimeout>;
  closePromise?: Promise<boolean>;
};
type RemoteGlobal = typeof globalThis & {
  __gobillRemoteLocks?: Map<number, RemoteLock>;
  __gobillRemoteNatSwept?: boolean;
};
const root = globalThis as RemoteGlobal;
const locks = root.__gobillRemoteLocks ||= new Map<number, RemoteLock>();
function alive(lock: RemoteLock) { return Date.now() < lock.expiresAt; }
function probe(host: string, port: number, timeout: number) {
  return new Promise<boolean>(resolve => {
    const socket = net.createConnection({ host, port });
    const timer = setTimeout(() => { socket.destroy(); resolve(false); }, timeout);
    socket.once('connect', () => { clearTimeout(timer); socket.destroy(); resolve(true); });
    socket.once('error', () => { clearTimeout(timer); resolve(false); });
  });
}

// IP server GoBill sebagaimana terlihat MikroTik, untuk src-address
// rule NAT. Opsional: hanya diterapkan bila GOBILL_SERVER_IP terisi
// dan valid (IPv4 atau CIDR IPv4, bukan 0.0.0.0/0). Terisi tapi tidak
// valid = gagal tertutup (remote ditolak) agar tidak diam-diam tanpa
// batasan. Kosong = tanpa src-address (diperingatkan di pesan start).
function serverSrcAddress(): string {
  const raw = String(process.env.GOBILL_SERVER_IP || '').trim();
  if (!raw) return '';
  const [ip, prefix, ...rest] = raw.split('/');
  const prefixOk = prefix === undefined || (/^\d{1,2}$/.test(prefix) && Number(prefix) >= 1 && Number(prefix) <= 32);
  if (rest.length || !net.isIPv4(ip) || !prefixOk)
    throw new Error('GOBILL_SERVER_IP tidak valid (harus IPv4 atau CIDR IPv4, mis. 10.0.0.5 atau 10.0.0.0/24). Perbaiki env lalu coba lagi.');
  return raw;
}
function isRemoteRule(rule: any) {
  const comment = String(rule.comment || '');
  return (comment === 'BILLING-REMOTE' || comment.startsWith('BILLING-REMOTE-')) && rule['.id'];
}
async function ensureNat(client: ReturnType<typeof routerOS>, remotePort: number, targetIP: string) {
  const rules = await client.comm('/ip/firewall/nat/print');
  const error = rosTrap(rules); if (error) throw new Error(`Gagal baca rule NAT router: ${error}`);
  // Hapus semua rule remote lama lalu buat baru persis: menghindari
  // atribut basi (mis. src-address lama) yang sulit di-unset via API,
  // dan bila add gagal tidak ada rule aktif yang tertinggal.
  for (const stale of rules.filter(isRemoteRule)) {
    const removed = await client.talk(['/ip/firewall/nat/remove', `=.id=${stale['.id']}`]);
    const trap = rosTrap(removed); if (trap) throw new Error(`Gagal hapus rule remote lama: ${trap}`);
  }
  const src = serverSrcAddress();
  const params: Record<string, string> = {
    chain: 'dstnat', action: 'dst-nat', protocol: 'tcp',
    'dst-port': String(remotePort), 'to-addresses': targetIP, 'to-ports': '80',
    comment: 'BILLING-REMOTE',
  };
  const keys = ['chain', 'action', 'protocol', 'dst-port', 'to-addresses', 'to-ports', 'comment'];
  if (src) { params['src-address'] = src; keys.push('src-address'); }
  const result = await client.comm('/ip/firewall/nat/add', params, keys);
  const trap = rosTrap(result); if (trap) throw new Error(`Gagal buat rule remote: ${trap}`);
}
async function disableNat(router: any) {
  const client = routerOS(router, 5000);
  if (!await client.connect()) throw new Error(`Gagal konek ke MikroTik ${router.ip_address}`);
  try {
    const rules = await client.comm('/ip/firewall/nat/print');
    const error = rosTrap(rules); if (error) throw new Error(`Gagal baca rule NAT router: ${error}`);
    for (const rule of rules.filter(isRemoteRule)) {
      if (rule.disabled === 'yes' || rule.disabled === 'true') continue;
      const result = await client.talk(['/ip/firewall/nat/set', `=.id=${rule['.id']}`, '=disabled=yes']);
      const trap = rosTrap(result); if (trap) throw new Error(`Gagal matikan rule remote: ${trap}`);
    }
  } finally { client.disconnect(); }
}
async function tryDisableNat(router: any): Promise<boolean> {
  try { await disableNat(router); return true; }
  catch (e: any) {
    console.error(`[remote] Gagal mematikan rule NAT BILLING-REMOTE di router ${router?.ip_address}: ${e?.message || e}`);
    return false;
  }
}
// Tutup lock: lepas dari map, bersihkan cookie jar, matikan NAT.
// Mengembalikan false bila NAT gagal dimatikan (rule mungkin masih
// aktif; operator bisa retry lewat release atau matikan manual).
function closeLock(routerId: number, lock: RemoteLock): Promise<boolean> {
  if (lock.closePromise) return lock.closePromise;
  lock.closePromise = (async () => {
    if (locks.get(routerId) === lock) locks.delete(routerId);
    if (lock.timer) clearTimeout(lock.timer);
    lock.cookies.clear(); lock.storage.local.clear(); lock.storage.session.clear();
    if (lock.natEnabled && lock.router) return tryDisableNat(lock.router);
    return true;
  })();
  return lock.closePromise;
}
function scheduleExpiry(routerId: number, lock: RemoteLock) {
  if (lock.timer) clearTimeout(lock.timer);
  lock.timer = setTimeout(() => { void closeLock(routerId, lock); }, Math.max(0, lock.expiresAt - Date.now()));
  lock.timer.unref?.();
}
function extendLock(routerId: number, lock: RemoteLock) {
  lock.expiresAt = Math.min(Date.now() + LOCK_TTL_MS, lock.hardDeadline);
  scheduleExpiry(routerId, lock);
}
function sweepExpiredLocks(exceptRouterId?: number) {
  for (const [id, lock] of locks) if (id !== exceptRouterId && !alive(lock)) void closeLock(id, lock);
}
// Dipanggil sekali saat server start (instrumentation.ts): tidak ada
// lock hidup di proses baru, jadi rule BILLING-REMOTE yang masih
// enabled adalah orphan dari proses sebelumnya (restart/crash) dan
// dimatikan. Konsekuensi: jangan jalankan >1 instance GoBill terhadap
// router yang sama — instance yang baru start akan mematikan NAT
// sesi instance lain (lock memang sudah in-memory per proses).
export async function sweepRemoteNatOnStartup() {
  if (root.__gobillRemoteNatSwept) return;
  root.__gobillRemoteNatSwept = true;
  try {
    const routers = await queryAll('SELECT * FROM routers');
    await Promise.allSettled(routers.map(async (router: any) => { await tryDisableNat(router); }));
  } catch (e: any) {
    console.error(`[remote] Sweep NAT saat startup gagal: ${e?.message || e}`);
  }
}

export async function startRemote(routerId: number, username: string, targetIP: string, user: SessionUser) {
  sweepExpiredLocks(routerId);
  const existing = locks.get(routerId);
  if (existing && alive(existing)) {
    // Pemilik lock membuka tab lagi untuk pelanggan yang sama: beri
    // URL yang sama (token sama) dan perpanjang sesi.
    if (existing.state === 'active' && existing.user === user.username && existing.targetIP === targetIP) {
      extendLock(routerId, existing);
      return {
        success: true, message: 'Sesi remote masih aktif, dibuka kembali.',
        port: existing.remotePort || DEFAULT_REMOTE_PORT,
        url: `/api/remote_proxy/${routerId}/${existing.token}/`,
        ip: targetIP, toPort: '80', router_id: routerId,
        expires_at: new Date(existing.expiresAt).toISOString(), nat: existing.natEnabled,
      };
    }
    return { success: false, locked: true, message: `Router ini sedang diremote oleh ${existing.user} untuk pelanggan ${existing.username} sejak ${new Date(existing.since).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}. Silakan tunggu sampai selesai.`, lock: { user: existing.user, pppoe: existing.username, since: new Date(existing.since).toISOString() } };
  }
  if (!targetIP) throw new Error('IP pelanggan kosong.');
  const now = Date.now();
  const lock: RemoteLock = {
    user: user.username, username, targetIP, proxyHost: '', proxyPort: 0,
    since: now, expiresAt: now + LOCK_TTL_MS, hardDeadline: now + LOCK_MAX_MS,
    state: 'starting', token: crypto.randomBytes(24).toString('base64url'),
    cookies: new Map(), storage: { local: new Map(), session: new Map() }, natEnabled: false,
  };
  // Reservasi lock SEBELUM await pertama: menutup race dua start
  // bersamaan yang sama-sama lolos cek lock.
  locks.set(routerId, lock);
  let oldNatDisableFailed = false;
  try {
    // Lock lama kedaluwarsa: matikan NAT-nya dulu (bila ada) agar
    // tidak tertinggal menunjuk pelanggan sebelumnya.
    if (existing && existing.natEnabled && existing.router)
      oldNatDisableFailed = !(await closeLock(routerId, existing));
    else if (existing) void closeLock(routerId, existing);
    const router = await queryOne('SELECT * FROM routers WHERE id=?', [routerId]);
    if (!router) throw new Error('Router tidak ditemukan.');
    const remotePort = Number(router.remote_port || DEFAULT_REMOTE_PORT);
    const portError = remotePortError(remotePort);
    if (portError)
      throw new Error(`Port remote router ini (${remotePort}) tidak aman dipakai. ${portError} Ubah di menu Router lalu coba lagi.`);
    lock.router = router; lock.remotePort = remotePort;
    // Probe dulu: bila server bisa menjangkau modem langsung, rule
    // NAT tidak perlu diaktifkan sama sekali.
    const reachable = await probe(targetIP, 80, 1500);
    if (!reachable) {
      const client = routerOS(router, 5000);
      if (!await client.connect()) throw new Error(`Gagal konek ke MikroTik ${router.ip_address}`);
      try { await ensureNat(client, remotePort, targetIP); }
      finally { client.disconnect(); }
      lock.natEnabled = true;
      lock.proxyHost = String(router.ip_address);
      lock.proxyPort = remotePort;
    }
    if (locks.get(routerId) !== lock) throw new Error('Sesi remote dibatalkan.');
    lock.state = 'active';
    lock.since = Date.now();
    lock.hardDeadline = lock.since + LOCK_MAX_MS;
    extendLock(routerId, lock);
    // Selalu URL proxy GoBill (bertoken sesi). URL langsung
    // http://ip-router:port tidak lagi diberikan: NAT kini dibatasi
    // src-address server dan dimatikan saat sesi berakhir, jadi URL
    // langsung dari browser umumnya tidak berfungsi dan hanya akan
    // menjadi jalur akses modem tanpa login GoBill.
    const url = `/api/remote_proxy/${routerId}/${lock.token}/`;
    const srcWarning = lock.natEnabled && !String(process.env.GOBILL_SERVER_IP || '').trim()
      ? ' PERINGATAN: GOBILL_SERVER_IP belum diset, rule NAT tidak dibatasi src-address selama sesi ini.'
      : '';
    const oldWarning = oldNatDisableFailed
      ? ' PERINGATAN: rule NAT sesi sebelumnya gagal dimatikan; periksa rule BILLING-REMOTE di router.'
      : '';
    return {
      success: true,
      message: `Remote aktif: modem ${targetIP} dibuka lewat proxy GoBill. Sesi 5 menit, diperpanjang saat aktif (maks 30 menit); rule NAT dimatikan otomatis saat selesai/kedaluwarsa.${srcWarning}${oldWarning}`,
      port: remotePort, url, ip: targetIP, toPort: '80', router_id: routerId,
      expires_at: new Date(lock.expiresAt).toISOString(), nat: lock.natEnabled,
    };
  } catch (e) {
    // Lepas reservasi; bila NAT sempat diaktifkan, matikan lagi
    // (eksplisit, karena closeLock bisa saja sudah berjalan saat
    // release di tengah start sebelum NAT aktif).
    if (locks.get(routerId) === lock) locks.delete(routerId);
    if (lock.timer) clearTimeout(lock.timer);
    lock.cookies.clear(); lock.storage.local.clear(); lock.storage.session.clear();
    if (lock.natEnabled && lock.router) await tryDisableNat(lock.router);
    throw e;
  }
}

export async function releaseRemote(routerId: number, user: SessionUser) {
  sweepExpiredLocks(routerId);
  const lock = locks.get(routerId);
  if (lock && alive(lock) && lock.user !== user.username && user.role !== 'super_admin')
    return { success: false, locked: true, message: `Remote router ini sedang dipakai ${lock.user} sejak ${new Date(lock.since).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}. Hanya pemilik lock atau super_admin yang bisa melepasnya.` };
  if (lock) {
    const natOk = await closeLock(routerId, lock);
    if (!natOk)
      return { success: false, message: 'Lock dilepas, tetapi rule NAT BILLING-REMOTE gagal dimatikan di router dan mungkin masih aktif. Coba release lagi, atau matikan rule tersebut manual di MikroTik.' };
    return { success: true, message: 'Remote selesai. Lock dilepas dan rule NAT dimatikan.' };
  }
  // Tidak ada lock di memori (sudah kedaluwarsa / server restart):
  // tetap coba matikan rule NAT agar operator punya jalur bersih-bersih.
  const router = routerId ? await queryOne('SELECT * FROM routers WHERE id=?', [routerId]) : null;
  if (!router) return { success: false, message: 'Router tidak ditemukan.' };
  const natOk = await tryDisableNat(router);
  if (!natOk)
    return { success: false, message: 'Tidak ada sesi remote aktif, tetapi rule NAT BILLING-REMOTE gagal dimatikan (router tidak terjangkau?). Matikan manual di MikroTik bila masih aktif.' };
  return { success: true, message: 'Tidak ada sesi remote aktif. Rule NAT BILLING-REMOTE dipastikan mati.' };
}

export function getRemoteLock(routerId: number, user: SessionUser) {
  const lock = locks.get(routerId);
  if (!lock) return null;
  if (!alive(lock)) { void closeLock(routerId, lock); return null; }
  if (lock.user !== user.username && user.role !== 'super_admin') return null;
  return lock;
}

function tokenEquals(given: string, expected: string) {
  const a = Buffer.from(given), b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
// Header request yang tidak boleh diteruskan ke modem pelanggan:
// kredensial GoBill (cookie sesi, Authorization, API key, CSRF),
// header proxy/forwarded (membocorkan IP & host GoBill), hop-by-hop,
// dan conditional cache. Origin/Referer ditulis ulang ke target.
const STRIP_REQUEST_HEADERS = new Set([
  'host', 'connection', 'content-length', 'transfer-encoding', 'keep-alive',
  'te', 'trailer', 'upgrade', 'proxy-connection', 'expect',
  'cookie', 'authorization', 'proxy-authorization', 'api-key', 'x-api-key',
  'x-auth-token', 'x-access-token', 'x-session-token', 'x-csrf-token', 'csrf-token',
  'origin', 'referer', 'referrer', 'forwarded', 'x-real-ip',
  'accept-encoding', // minta respons polos agar HTML bisa ditulis ulang
  'if-none-match', 'if-modified-since', 'if-match', 'if-unmodified-since', 'if-range',
]);
function stripRequestHeader(name: string) {
  const n = name.toLowerCase();
  return STRIP_REQUEST_HEADERS.has(n) || n.startsWith('x-forwarded-') || n.startsWith('sec-');
}
// Header respons perangkat yang tidak boleh diteruskan apa adanya ke
// browser di origin GoBill: Set-Cookie (menimpa cookie GoBill),
// HSTS/Clear-Site-Data/alt-svc (mengutak-atik origin GoBill),
// www-authenticate (prompt kredensial di origin GoBill; modem
// Basic/Digest auth memang tidak didukung lewat proxy ini), serta
// header keamanan/cache yang diganti nilai kita sendiri.
const STRIP_RESPONSE_HEADERS = new Set([
  'transfer-encoding', 'connection', 'content-length', 'keep-alive',
  'set-cookie', 'set-cookie2', 'www-authenticate', 'proxy-authenticate',
  'strict-transport-security', 'clear-site-data', 'alt-svc', 'service-worker-allowed',
  'content-security-policy', 'content-security-policy-report-only',
  'x-frame-options', 'cross-origin-opener-policy', 'cross-origin-embedder-policy',
  'cross-origin-resource-policy', 'permissions-policy', 'referrer-policy',
  'x-content-type-options', 'cache-control', 'expires', 'pragma', 'age',
  'etag', 'last-modified', 'vary', 'location', 'refresh',
]);
function updateCookieJar(lock: RemoteLock, setCookie: string[] | undefined) {
  for (const header of setCookie || []) {
    const [pair, ...attrs] = header.split(';');
    const eq = pair.indexOf('=');
    if (eq <= 0) continue;
    const name = pair.slice(0, eq).trim();
    const value = pair.slice(eq + 1).trim();
    if (!/^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/.test(name) || value.length > 4096) continue;
    let expired = !value;
    for (const attr of attrs) {
      const [k, v] = attr.split('=').map(s => s.trim().toLowerCase());
      if (k === 'max-age' && Number(v) <= 0) expired = true;
      if (k === 'expires' && v && Date.parse(v) <= Date.now()) expired = true;
    }
    if (expired) lock.cookies.delete(name);
    else if (lock.cookies.has(name) || lock.cookies.size < 50) lock.cookies.set(name, value);
  }
}
function decompress(raw: Buffer, encoding: string): Buffer | null {
  try {
    if (encoding.includes('gzip')) return zlib.gunzipSync(raw);
    if (encoding.includes('br')) return zlib.brotliDecompressSync(raw);
    if (encoding.includes('deflate')) {
      try { return zlib.inflateSync(raw); } catch { return zlib.inflateRawSync(raw); }
    }
  } catch { return null; }
  return null;
}
function escapeRegExp(s: string) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
// ONT sering me-redirect / menaut ke IP LAN-nya sendiri (192.168.1.1,
// 10.0.0.1, dst) yang tidak terjangkau browser operator: URL absolut
// ke IP privat mana pun dianggap menunjuk modem ini dan ditulis ulang
// ke prefix proxy. URL publik (mis. tautan vendor) dibiarkan.
function isPrivateHost(hostname: string) {
  const m = hostname.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return hostname === 'localhost';
  const [a, b] = [Number(m[1]), Number(m[2])];
  return a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254);
}
const URL_ATTRS = 'src|href|action|background|poster|data|longdesc|dynsrc|lowsrc|code|codebase|usemap|profile|manifest|xmlns:xlink';
function rewriteBody(text: string, prefix: string, hosts: string[]) {
  let out = text
    // Atribut URL berkutip maupun tanpa kutip, path absolut -> prefix.
    // (?!/) menjaga protocol-relative //cdn... tetap utuh.
    .replace(new RegExp(`(\\b(?:${URL_ATTRS})\\s*=\\s*["'])\\/(?!/)`, 'gi'), `$1${prefix}/`)
    .replace(new RegExp(`(\\b(?:${URL_ATTRS})\\s*=\\s*)\\/(?!/)(?=[^\\s>"'])`, 'gi'), `$1${prefix}/`)
    // srcset: tiap kandidat "url descriptor" dipisah koma.
    .replace(/(\bsrcset\s*=\s*["'])([^"']*)/gi, (_m, head, value) =>
      head + value.replace(/(^|,\s*)\/(?!\/)/g, `$1${prefix}/`))
    // <base href="/"> modem akan mengacaukan resolusi relatif: ganti.
    .replace(/(<base\b[^>]*\bhref\s*=\s*["'])[^"']*/gi, `$1${prefix}/`)
    .replace(/url\(\s*(['"]?)\/(?!\/)/gi, `url($1${prefix}/`)
    .replace(/(\burl\s*=\s*['"]?)\/(?!\/)/gi, `$1${prefix}/`)
    // Meta refresh content="0;url=/login.asp" tertangani pola url= di atas.
    // String path absolut di JS inline/eksternal pada konteks yang
    // jelas-jelas navigasi/request (bukan semua string '/...').
    // Guard (?!api/remote_proxy/) mencegah rewrite dobel bila pola
    // atribut di atas sudah menangani string yang sama (mis. .href=).
    .replace(/(\b(?:location(?:\.href)?|window\.location(?:\.href)?|top\.location(?:\.href)?|parent\.location(?:\.href)?|self\.location(?:\.href)?)\s*=\s*['"])\/(?!\/)(?!api\/remote_proxy\/)/g, `$1${prefix}/`)
    .replace(/(\b(?:location\.(?:assign|replace)|window\.open|fetch|importScripts)\s*\(\s*['"])\/(?!\/)(?!api\/remote_proxy\/)/g, `$1${prefix}/`)
    .replace(/(\.(?:src|href|action)\s*=\s*['"])\/(?!\/)(?!api\/remote_proxy\/)/g, `$1${prefix}/`)
    .replace(/(\burl\s*:\s*['"])\/(?!\/)(?!api\/remote_proxy\/)/g, `$1${prefix}/`);
  for (const host of hosts)
    out = out.replace(new RegExp(`https?://${escapeRegExp(host)}(?=/|["'\\s<>]|$)`, 'gi'), prefix);
  // URL absolut ke IP privat lain (IP LAN ONT) -> prefix.
  out = out.replace(/https?:\/\/(\d{1,3}(?:\.\d{1,3}){3})(?::\d+)?(?=\/|["'\s<>]|$)/gi,
    (m, ip) => (isPrivateHost(ip) ? prefix : m));
  return out;
}
function rewriteLocation(location: string, prefix: string, hosts: Set<string>) {
  if (location === prefix || location.startsWith(`${prefix}/`)) return location;
  if (location.startsWith('/') && !location.startsWith('//')) return prefix + location;
  try {
    const u = new URL(location);
    const hostPort = u.port ? `${u.hostname}:${u.port}` : u.hostname;
    if (hosts.has(hostPort) || hosts.has(u.hostname) || isPrivateHost(u.hostname))
      return prefix + u.pathname + u.search + u.hash;
  } catch { /* relatif / tidak valid: biarkan, resolve terhadap URL proxy */ }
  return location;
}
// Shim yang disuntikkan paling awal di dokumen modem: menulis ulang
// URL absolut (path /... atau IP privat) yang dibangun JS saat runtime
// (fetch/XHR/window.open/sendBeacon/setAttribute/properti src-href)
// ke prefix token. Tanpa shim, request itu lari ke origin GoBill
// tanpa token (403) atau ke IP LAN ONT (tidak terjangkau) dan halaman
// tampil blank. Shim tidak menyentuh cookie/storage GoBill; dokumen
// tetap sandbox opaque-origin.
function proxyShim(prefix: string, hosts: string[], seedCookies: [string, string][], seedStorage: { local: [string, string][]; session: [string, string][] }) {
  return `<script>(function(){var P=${JSON.stringify(prefix)},H=${JSON.stringify(hosts)};
function rw(u){try{if(typeof u!=='string'||!u)return u;
if(u.charAt(0)==='/'&&u.charAt(1)!=='/')return u.indexOf(P+'/')===0||u===P?u:P+u;
var m=u.match(/^https?:\\/\\/([^\\/?#]+)([\\/?#].*)?$/i);if(!m)return u;
var host=m[1].toLowerCase(),name=host.split(':')[0];
var priv=/^(10\\.|127\\.|192\\.168\\.|169\\.254\\.|172\\.(1[6-9]|2\\d|3[01])\\.)/.test(name)||name==='localhost';
if(priv||H.indexOf(host)>=0||H.indexOf(name)>=0)return P+(m[2]&&m[2].charAt(0)==='/'?m[2]:'/'+(m[2]||''));
return u;}catch(e){return u;}}
var rawFetch=window.fetch;
function sync(path,obj){try{var body=JSON.stringify(obj);
if(navigator.sendBeacon&&navigator.sendBeacon(P+path,new Blob([body],{type:'text/plain'})))return;
if(rawFetch)rawFetch(P+path,{method:'POST',mode:'no-cors',headers:{'content-type':'text/plain'},body:body,keepalive:true}).catch(function(){});}catch(e){}}
// --- document.cookie in-memory, di-seed dari cookie jar server ---
// Dokumen sandbox opaque-origin: cookie asli tidak ada dan
// Set-Cookie modem sengaja tidak diteruskan ke browser. Script ONT
// (ZTE start.ghtml dkk) yang memeriksa document.cookie setelah
// login akan melihat kosong lalu blank/redirect. Seed ini hanya
// cookie modem sesi ini, bukan cookie GoBill.
var jar={};${JSON.stringify(seedCookies)}.forEach(function(kv){jar[kv[0]]=kv[1];});
function cookieString(){var out=[];for(var k in jar)out.push(k+'='+jar[k]);return out.join('; ');}
function setCookie(v,remote){try{var parts=String(v).split(';'),pair=parts[0],eq=pair.indexOf('=');
if(eq<=0)return;var name=pair.slice(0,eq).trim(),val=pair.slice(eq+1).trim(),exp=0;
for(var i=1;i<parts.length;i++){var a=parts[i].split('='),ak=a[0].trim().toLowerCase(),av=(a[1]||'').trim();
if(ak==='max-age')exp=Date.now()+Number(av)*1000;
if(ak==='expires'){var t=Date.parse(av);if(t)exp=t;}}
if(!val||(exp&&exp<=Date.now()))delete jar[name];else jar[name]=val;
if(!remote)sync('/__gobill_cookie__',{name:name,value:val,expires:exp});
broadcast({t:'cookie',name:name,value:val,expires:exp});}catch(e){}}
try{Object.defineProperty(document,'cookie',{configurable:true,get:cookieString,set:function(v){setCookie(v,false);}});}catch(e){}
// --- localStorage/sessionStorage in-memory per sesi ---
function makeStorage(area,seed){var map={};seed.forEach(function(kv){map[kv[0]]=kv[1];});
var st={getItem:function(k){k=String(k);return k in map?map[k]:null;},
setItem:function(k,v){k=String(k);v=String(v);map[k]=v;st[k]=v;
sync('/__gobill_storage__',{area:area,key:k,value:v});
broadcast({t:'storage',area:area,key:k,value:v});},
removeItem:function(k){k=String(k);delete map[k];delete st[k];
sync('/__gobill_storage__',{area:area,key:k,value:null});
broadcast({t:'storage',area:area,key:k,value:null});},
clear:function(){for(var k in map){delete map[k];delete st[k];}
sync('/__gobill_storage__',{area:area,key:null,value:null});
broadcast({t:'storage',area:area,key:null,value:null});},
key:function(i){var ks=Object.keys(map);return i<ks.length?ks[i]:null;},
_apply:function(k,v){if(k===null){for(var x in map){delete map[x];delete st[x];}}
else if(v===null){delete map[k];delete st[k];}else{map[k]=v;st[k]=v;}}};
Object.defineProperty(st,'length',{get:function(){return Object.keys(map).length;}});
for(var k in map)st[k]=map[k];return st;}
var storages={local:makeStorage('local',${JSON.stringify(seedStorage.local)}),
session:makeStorage('session',${JSON.stringify(seedStorage.session)})};
[['localStorage','local'],['sessionStorage','session']].forEach(function(pair){
var ok=false;try{void window[pair[0]];ok=true;}catch(e){}
if(!ok){try{Object.defineProperty(window,pair[0],{configurable:true,value:storages[pair[1]]});}catch(e){}
try{if(window[pair[0]]!==storages[pair[1]]&&window.Window)Object.defineProperty(Window.prototype,pair[0],{configurable:true,get:function(){return storages[pair[1]];}});}catch(e){}}});
// Sinkron antar-frame (tiap frame dokumen opaque sendiri-sendiri):
// perubahan cookie/storage disiarkan via postMessage lewat top.
var relaying=false;
function broadcast(msg){if(relaying)return;try{msg.__gobillProxy=1;
if(window.top&&window.top!==window)window.top.postMessage(msg,'*');
else for(var i=0;i<window.frames.length;i++)try{window.frames[i].postMessage(msg,'*');}catch(e){}}catch(e){}}
try{window.addEventListener('message',function(ev){var d=ev.data;
if(!d||!d.__gobillProxy)return;relaying=true;try{
if(d.t==='cookie')setCookie(d.name+'='+d.value+(d.expires?'; expires='+new Date(d.expires).toUTCString():''),true);
if(d.t==='storage'&&storages[d.area])storages[d.area]._apply(d.key,d.value);
if(window.top===window)for(var i=0;i<window.frames.length;i++)
try{if(ev.source!==window.frames[i])window.frames[i].postMessage(d,'*');}catch(e){}
}catch(e){}relaying=false;});}catch(e){}
// Akses lain yang melempar di opaque-origin: jadikan no-op aman.
try{Object.defineProperty(document,'domain',{configurable:true,get:function(){return '';},set:function(){}});}catch(e){}
try{['pushState','replaceState'].forEach(function(k){var orig=history[k];
history[k]=function(){try{return orig.apply(history,arguments);}catch(e){}};});}catch(e){}
try{void window.indexedDB;}catch(e){try{Object.defineProperty(window,'indexedDB',{configurable:true,value:undefined});}catch(e2){}}
try{var of=window.fetch;if(of)window.fetch=function(i,o){try{if(typeof i==='string')i=rw(i);else if(i&&i.url)i=new Request(rw(i.url),i);}catch(e){}return of.call(this,i,o);};}catch(e){}
try{var xo=XMLHttpRequest.prototype.open;XMLHttpRequest.prototype.open=function(m,u){try{u=rw(u);}catch(e){}return xo.apply(this,[m,u].concat([].slice.call(arguments,2)));};}catch(e){}
try{var wo=window.open;window.open=function(u){try{u=rw(u);}catch(e){}return wo.apply(this,[u].concat([].slice.call(arguments,1)));};}catch(e){}
try{if(navigator.sendBeacon){var sb=navigator.sendBeacon.bind(navigator);navigator.sendBeacon=function(u,d){return sb(rw(u),d);};}}catch(e){}
try{['assign','replace'].forEach(function(k){var orig=window.location[k];if(orig)window.location[k]=function(u){return orig.call(window.location,rw(u));};});}catch(e){}
try{var sa=Element.prototype.setAttribute;Element.prototype.setAttribute=function(n,v){try{if(/^(src|href|action|background|poster|data)$/i.test(n))v=rw(v);}catch(e){}return sa.call(this,n,v);};}catch(e){}
try{[['HTMLImageElement','src'],['HTMLScriptElement','src'],['HTMLIFrameElement','src'],['HTMLFrameElement','src'],['HTMLLinkElement','href'],['HTMLAnchorElement','href'],['HTMLFormElement','action'],['HTMLInputElement','src'],['HTMLSourceElement','src'],['HTMLEmbedElement','src']].forEach(function(pair){var C=window[pair[0]];if(!C)return;var d=Object.getOwnPropertyDescriptor(C.prototype,pair[1]);if(d&&d.set&&d.configurable){Object.defineProperty(C.prototype,pair[1],{get:d.get,set:function(v){d.set.call(this,rw(v));},configurable:true,enumerable:d.enumerable});}});}catch(e){}
})();</script>`;
}
function injectShim(html: string, prefix: string, hosts: string[], lock: RemoteLock) {
  const shim = proxyShim(prefix, hosts, [...lock.cookies], {
    local: [...lock.storage.local], session: [...lock.storage.session],
  });
  if (/<head\b[^>]*>/i.test(html)) return html.replace(/<head\b[^>]*>/i, m => m + shim);
  if (/<html\b[^>]*>/i.test(html)) return html.replace(/<html\b[^>]*>/i, m => m + shim);
  if (/<frameset\b[^>]*>/i.test(html)) return html.replace(/<frameset\b[^>]*>/i, m => shim + m);
  return shim + html;
}
// Modem kerap mengirim content-type kosong/aneh (octet-stream,
// text/plain untuk .js/.css, tanpa tipe untuk gambar) yang lalu
// diblokir nosniff. Tebak dari ekstensi path bila tipe generik.
const EXT_TYPES: Record<string, string> = {
  html: 'text/html', htm: 'text/html', asp: 'text/html', aspx: 'text/html',
  php: 'text/html', jsp: 'text/html', shtml: 'text/html', ghtml: 'text/html',
  css: 'text/css', js: 'text/javascript', mjs: 'text/javascript',
  json: 'application/json', xml: 'application/xml', txt: 'text/plain',
  gif: 'image/gif', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg',
  ico: 'image/x-icon', svg: 'image/svg+xml', bmp: 'image/bmp', webp: 'image/webp',
  woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf',
};
function inferContentType(declared: string, targetPath: string, payload: Buffer) {
  const base = declared.split(';')[0].trim().toLowerCase();
  const ext = (targetPath.split('?')[0].match(/\.([a-z0-9]+)$/i)?.[1] || '').toLowerCase();
  const byExt = EXT_TYPES[ext];
  const generic = !base || base === 'application/octet-stream' || base === 'binary/octet-stream'
    || base === 'application/x-unknown' || base === 'text/plain' && byExt && byExt !== 'text/plain'
    || base === 'text/html' && byExt && !byExt.startsWith('text/html');
  if (generic && byExt) return byExt;
  if (!base) {
    const head = payload.subarray(0, 512).toString('latin1').trimStart().toLowerCase();
    if (head.startsWith('<!doctype html') || head.startsWith('<html') || head.startsWith('<frameset') || head.startsWith('<head') || head.startsWith('<body'))
      return 'text/html';
    if (payload.subarray(0, 4).toString('latin1') === 'GIF8') return 'image/gif';
    if (payload[0] === 0x89 && payload[1] === 0x50) return 'image/png';
    if (payload[0] === 0xff && payload[1] === 0xd8) return 'image/jpeg';
  }
  return base;
}

export async function proxyRemote(routerId: number, user: SessionUser | null, request: Request, path: string) {
  const lock = locks.get(routerId);
  if (lock && !alive(lock)) void closeLock(routerId, lock);
  const active = lock && alive(lock) ? lock : null;
  let targetPath = (path || '/').replace(/^\/api\/remote_proxy\/\d+/, '') || '/';
  let tokenOk = false;
  if (active) {
    const match = targetPath.match(/^\/([A-Za-z0-9_-]+)(\/.*)?$/);
    if (match && tokenEquals(match[1], active.token)) { tokenOk = true; targetPath = match[2] || '/'; }
  }
  const userOk = !!(active && user && (active.user === user.username || user.role === 'super_admin'));
  if (!active || active.state !== 'active' || (!tokenOk && !userOk))
    return Response.json({ success: false, message: 'Sesi remote tidak aktif. Klik Remote dulu.' }, { status: 403 });
  const prefix = `/api/remote_proxy/${routerId}/${active.token}`;
  // Dokumen modem di-sandbox -> origin opaque ("null"). AJAX relatif
  // modem ke jalur proxy adalah request cross-origin; izinkan baca
  // respons hanya untuk origin opaque itu (token di URL tetap wajib,
  // cookie tidak dipakai). Endpoint GoBill lain tidak memberi header
  // ini, jadi JS modem tetap tidak bisa membaca API GoBill.
  const opaqueOrigin = request.headers.get('origin') === 'null';
  if (request.method === 'OPTIONS' && request.headers.get('access-control-request-method')) {
    const requested = String(request.headers.get('access-control-request-headers') || '')
      .split(',').map(h => h.trim().toLowerCase())
      .filter(h => /^[a-z0-9-]+$/.test(h) && !stripRequestHeader(h));
    const headers = new Headers({
      'access-control-allow-origin': 'null',
      'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE,HEAD,OPTIONS',
      'access-control-allow-headers': requested.length ? requested.join(', ') : 'content-type, x-requested-with',
      'access-control-max-age': '600',
      'cache-control': 'no-store',
      vary: 'Origin, Access-Control-Request-Headers',
    });
    return new Response(null, { status: 204, headers });
  }
  extendLock(routerId, active);
  // Endpoint sinkron shim: cookie/storage yang ditulis JS modem
  // disimpan per lock di server (dokumen sandbox tidak punya cookie/
  // storage asli). Hanya sesudah otorisasi token/user di atas, body
  // dibatasi kecil, tidak diteruskan ke modem, dan mati bersama lock.
  if (request.method === 'POST' && (targetPath === '/__gobill_cookie__' || targetPath === '/__gobill_storage__')) {
    const syncHeaders = new Headers({ 'cache-control': 'no-store' });
    if (opaqueOrigin) { syncHeaders.set('access-control-allow-origin', 'null'); syncHeaders.set('vary', 'Origin'); }
    try {
      const raw = await request.text();
      if (raw.length > 16384) return new Response(null, { status: 413, headers: syncHeaders });
      const data = JSON.parse(raw || '{}');
      if (targetPath === '/__gobill_cookie__') {
        const name = String(data.name || ''), value = String(data.value ?? '');
        if (/^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/.test(name) && value.length <= 4096) {
          if (!value || (Number(data.expires) > 0 && Number(data.expires) <= Date.now())) active.cookies.delete(name);
          else if (active.cookies.has(name) || active.cookies.size < 50) active.cookies.set(name, value);
        }
      } else {
        const area = data.area === 'session' ? active.storage.session : data.area === 'local' ? active.storage.local : null;
        if (area) {
          if (data.key === null || data.key === undefined) area.clear();
          else {
            const key = String(data.key).slice(0, 256);
            if (data.value === null || data.value === undefined) area.delete(key);
            else if (area.has(key) || area.size < 100) area.set(key, String(data.value).slice(0, 4096));
          }
        }
      }
    } catch { /* body rusak: abaikan, jangan gagalkan halaman modem */ }
    return new Response(null, { status: 204, headers: syncHeaders });
  }
  const host = active.proxyHost || active.targetIP, port = active.proxyPort || 80;
  const hostHeader = port === 80 ? host : `${host}:${port}`;
  const hosts = new Set<string>([active.targetIP, `${active.targetIP}:80`]);
  if (active.proxyHost) { hosts.add(active.proxyHost); hosts.add(`${active.proxyHost}:${active.proxyPort}`); }
  if (active.router?.ip_address) {
    hosts.add(String(active.router.ip_address));
    if (active.remotePort) hosts.add(`${active.router.ip_address}:${active.remotePort}`);
  }
  const query = new URL(request.url).search;
  const body = request.method === 'GET' || request.method === 'HEAD'
    ? undefined : Buffer.from(await request.arrayBuffer());
  return new Promise<Response>(resolve => {
    const headers: Record<string, string> = {};
    request.headers.forEach((v, k) => { if (!stripRequestHeader(k)) headers[k] = v; });
    headers.host = hostHeader;
    headers.origin = `http://${hostHeader}`;
    headers.referer = `http://${hostHeader}/`;
    if (active.cookies.size)
      headers.cookie = [...active.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
    if (body) headers['content-length'] = String(body.length);
    const fail502 = (message: string) => {
      const h = new Headers({ 'cache-control': 'no-store' });
      if (opaqueOrigin) { h.set('access-control-allow-origin', 'null'); h.set('vary', 'Origin'); }
      resolve(Response.json({ success: false, message }, { status: 502, headers: h }));
    };
    const outgoing = http.request({ host, port, path: targetPath + query, method: request.method, headers, timeout: 15000 }, incoming => {
      const chunks: Buffer[] = [];
      incoming.on('data', (chunk: Buffer) => chunks.push(Buffer.from(chunk)));
      incoming.on('error', (e: Error) => fail502(`Gagal membaca respons modem pelanggan: ${e.message}`));
      incoming.on('end', () => {
        try {
          updateCookieJar(active, incoming.headers['set-cookie']);
          const responseHeaders = new Headers();
          for (const [key, value] of Object.entries(incoming.headers))
            if (value && !STRIP_RESPONSE_HEADERS.has(key.toLowerCase()))
              responseHeaders.set(key, Array.isArray(value) ? value.join(', ') : String(value));
          const location = incoming.headers.location;
          if (location) responseHeaders.set('location', rewriteLocation(String(location), prefix, hosts));
          const refresh = incoming.headers.refresh;
          if (refresh) {
            const m = String(refresh).match(/^(\s*\d+(?:\.\d+)?\s*;\s*url\s*=\s*)['"]?([^'"]+)['"]?\s*$/i);
            responseHeaders.set('refresh', m ? m[1] + rewriteLocation(m[2], prefix, hosts) : String(refresh));
          }
          let payload: Buffer = Buffer.concat(chunks);
          const encoding = String(incoming.headers['content-encoding'] || '').toLowerCase();
          if (encoding && payload.length) {
            const decoded = decompress(payload, encoding);
            if (decoded) { payload = decoded; responseHeaders.delete('content-encoding'); }
          }
          const declaredType = String(incoming.headers['content-type'] || '');
          const contentType = inferContentType(declaredType, targetPath, payload);
          const isHtml = contentType.includes('text/html') || contentType.includes('application/xhtml+xml');
          const isText = isHtml || contentType.includes('text/css')
            || contentType.includes('javascript') || contentType.includes('ecmascript');
          if (isText && !responseHeaders.has('content-encoding')) {
            // Halaman ONT lama sering ber-charset gb2312/big5/windows-1252;
            // decode sesuai charset deklarasi lalu kirim ulang UTF-8 agar
            // rewrite tidak merusak teks.
            const charset = declaredType.match(/charset=([\w-]+)/i)?.[1] || 'utf-8';
            let text: string;
            try { text = new TextDecoder(charset).decode(payload); }
            catch { text = payload.toString('utf8'); }
            text = rewriteBody(text, prefix, [...hosts]);
            if (isHtml) text = injectShim(text, prefix, [...hosts], active);
            payload = Buffer.from(text, 'utf8');
            responseHeaders.set('content-type', `${contentType}; charset=utf-8`);
          } else if (contentType && contentType !== declaredType.split(';')[0].trim().toLowerCase()) {
            responseHeaders.set('content-type', contentType);
          }
          // Isolasi dokumen modem di origin GoBill. TANPA
          // allow-same-origin: allow-scripts+allow-same-origin pada
          // origin yang sama meniadakan isolasi (JS modem bisa
          // memanggil API GoBill sebagai user login). Konsekuensi:
          // JS modem tidak bisa akses cookie/localStorage GoBill dan
          // tidak bisa membaca API GoBill; form & AJAX relatif tetap
          // jalan lewat token sesi + CORS origin-opaque di atas.
          // Isolasi penuh tetap butuh origin/subdomain terpisah.
          // allow-top-navigation-by-user-activation: frameset ONT yang
          // menavigasi target=_top setelah klik login tidak lagi
          // terblokir diam-diam (halaman blank); navigasi otomatis
          // tanpa gestur user tetap dilarang, origin tetap opaque.
          responseHeaders.set('content-security-policy',
            'sandbox allow-scripts allow-forms allow-modals allow-popups allow-downloads allow-top-navigation-by-user-activation');
          responseHeaders.set('x-content-type-options', 'nosniff');
          responseHeaders.set('referrer-policy', 'no-referrer');
          responseHeaders.set('cache-control', 'no-store');
          responseHeaders.set('cross-origin-opener-policy', 'same-origin');
          responseHeaders.set('x-frame-options', 'SAMEORIGIN');
          if (opaqueOrigin) {
            responseHeaders.set('access-control-allow-origin', 'null');
            responseHeaders.set('vary', 'Origin');
          }
          const status = incoming.statusCode || 502;
          const nullBody = request.method === 'HEAD' || status === 204 || status === 205 || status === 304;
          if (!nullBody) responseHeaders.set('content-length', String(payload.length));
          resolve(new Response(nullBody ? null : new Uint8Array(payload), { status, headers: responseHeaders }));
        } catch (e: any) {
          fail502(`Gagal memproses respons modem pelanggan: ${e?.message || e}`);
        }
      });
    });
    outgoing.on('timeout', () => outgoing.destroy(new Error('timeout')));
    outgoing.on('error', e => fail502(`Gagal menghubungi modem pelanggan (${host}:${port}): ${e.message}`));
    if (body) outgoing.write(body);
    outgoing.end();
  });
}
