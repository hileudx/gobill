import crypto from 'node:crypto';
import { cookies } from 'next/headers';
import { NextRequest, NextResponse } from 'next/server';
import { queryExec, queryOne } from './db';

export type SessionUser = {
  id: number;
  username: string;
  name: string;
  role: string;
  permissions?: Record<string, boolean>;
  session_version?: number;
};

const COOKIE = 'gobill_session';

function secret(): string {
  const s = process.env.SESSION_SECRET || '';
  if (!s.trim()) throw new Error('SESSION_SECRET wajib diisi (minimal 16 karakter).');
  if (s.length < 16) throw new Error('SESSION_SECRET terlalu pendek (minimal 16 karakter).');
  return s;
}

function b64url(buf: Buffer | string) {
  const b = Buffer.isBuffer(buf) ? buf : Buffer.from(buf);
  return b.toString('base64url');
}
function b64urlDecode(s: string) {
  return Buffer.from(s, 'base64url');
}

function sign(payload: string) {
  return crypto.createHmac('sha256', secret()).update(payload).digest('hex');
}

export function createSessionToken(u: SessionUser) {
  const payloadObj = { user: { id: u.id, username: u.username, name: u.name, role: u.role }, exp: Date.now() + 7 * 24 * 60 * 60 * 1000, sv: u.session_version || 0 };
  const payload = b64url(JSON.stringify(payloadObj));
  return payload + '.' + sign(payload);
}

export function verifySessionToken(tok: string): SessionUser | null {
  if (!tok) return null;
  const parts = tok.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  const expected = sign(parts[0]);
  const a = Buffer.from(parts[1]);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const data = JSON.parse(b64urlDecode(parts[0]).toString('utf8'));
    if (!data?.exp || data.exp < Date.now()) return null;
    const u = data.user || {};
    return { id: Number(u.id), username: String(u.username || ''), name: String(u.name || ''), role: String(u.role || ''), session_version: Number(data.sv || 0) };
  } catch {
    return null;
  }
}

export function getSessionFromRequest(req: NextRequest): SessionUser | null {
  const tok = req.cookies.get(COOKIE)?.value || '';
  return verifySessionToken(tok);
}

export async function freshUser(req: NextRequest): Promise<{ user: SessionUser | null; status: 'ok' | 'unauthenticated' | 'unavailable' }> {
  const u = getSessionFromRequest(req);
  if (!u) return { user: null, status: 'unauthenticated' };
  try {
    const row = await queryOne('SELECT id, username, name, role, permissions, session_version FROM users WHERE id = ?', [u.id]);
    if (!row || String(row.username) !== u.username || Number(row.session_version || 0) !== Number(u.session_version || 0)) {
      return { user: null, status: 'unauthenticated' };
    }
    const role = String(row.role || '');
    return {
      user: {
        id: Number(row.id),
        username: String(row.username),
        name: String(row.name),
        role,
        permissions: parsePermissions(role, String(row.permissions || '')),
        session_version: Number(row.session_version || 0),
      },
      status: 'ok',
    };
  } catch (e) {
    console.error('[auth] freshUser error', e);
    return { user: null, status: 'unavailable' };
  }
}

export function json(data: any, status = 200) {
  return NextResponse.json(data, { status });
}
export function fail(message: string, status = 400) {
  return json({ success: false, message }, status);
}
export function ok(message: string, extra: any = {}) {
  return json({ success: true, message, ...extra });
}

// Cek Origin terpusat anti-CSRF (S7), dipanggil requireUser (semua route
// terautentikasi) dan eksplisit di login/logout. Aturan: method non-GET
// dengan Origin yang host-nya beda -> 403; Sec-Fetch-Site: cross-site ->
// 403; Origin absen lolos (klien non-browser / same-origin lama), karena
// cookie sesi SameSite=Strict tetap jadi pagar utama.
export function checkSameOrigin(req: NextRequest): NextResponse | null {
  if ((req.method || 'GET').toUpperCase() === 'GET') return null;
  const fetchSite = (req.headers.get('sec-fetch-site') || '').trim().toLowerCase();
  if (fetchSite === 'cross-site') return fail('Permintaan lintas situs ditolak.', 403);
  const origin = (req.headers.get('origin') || '').trim();
  if (!origin) return null;
  let originHost = '';
  try { originHost = new URL(origin).host.toLowerCase(); } catch { return fail('Origin tidak valid.', 403); }
  const hosts = new Set<string>();
  const host = (req.headers.get('host') || '').trim().toLowerCase();
  if (host) hosts.add(host);
  if (req.nextUrl?.host) hosts.add(req.nextUrl.host.toLowerCase());
  // Di belakang proxy/tunnel tepercaya, Host bisa berupa host internal
  // sedangkan Origin memakai host publik: terima x-forwarded-host.
  if (process.env.TRUST_PROXY === '1') {
    const fwd = (req.headers.get('x-forwarded-host') || '').split(',')[0].trim().toLowerCase();
    if (fwd) hosts.add(fwd);
  }
  if (!originHost || (hosts.size && !hosts.has(originHost))) return fail('Origin tidak cocok.', 403);
  return null;
}

// Error 500 generik untuk klien; detail hanya ke log server (S7).
export function serverError(context: string, e: unknown, message = 'Terjadi kesalahan server.') {
  console.error(context, e);
  return fail(message, 500);
}

// Saring IP/host dari pesan operator (mis. trap MikroTik) sebelum dikirim
// ke klien, tanpa membuang isi pesannya.
export function sanitizeOperatorMessage(message: string): string {
  return String(message || '')
    .replace(/https?:\/\/[^\s'")]+/gi, '[url]')
    .replace(/\b(?:\d{1,3}\.){3}\d{1,3}(?::\d+)?\b/g, '[IP]')
    .replace(/\b(?=[0-9a-f:]*[a-f])[0-9a-f]{0,4}(?::[0-9a-f]{0,4}){2,}\b/gi, '[IP]');
}

export async function requireUser(req: NextRequest): Promise<SessionUser | NextResponse> {
  const originError = checkSameOrigin(req);
  if (originError) return originError;
  const r = await freshUser(req);
  if (r.status === 'unavailable') return fail('Server sibuk, silakan coba lagi.', 503);
  if (r.status !== 'ok' || !r.user) return fail('Session habis. Silakan login ulang.', 401);
  return r.user;
}

export async function requireCap(req: NextRequest, key: string): Promise<SessionUser | NextResponse> {
  const u = await requireUser(req);
  if (u instanceof NextResponse) return u;
  if (!hasCapability(u, key)) return fail('Akses ditolak.', 403);
  return u;
}

export async function requireRole(req: NextRequest, roles: string[]): Promise<SessionUser | NextResponse> {
  const u = await requireUser(req);
  if (u instanceof NextResponse) return u;
  if (!roles.includes(u.role)) return fail('Akses ditolak.', 403);
  return u;
}

export function setSessionCookie(res: NextResponse, req: NextRequest, u: SessionUser) {
  let secure = process.env.COOKIE_SECURE === 'true' || process.env.COOKIE_SECURE === '1';
  if (req.nextUrl.protocol === 'https:') secure = true;
  if (!secure && process.env.TRUST_PROXY === '1') {
    const proto = (req.headers.get('x-forwarded-proto') || '').split(',')[0].trim();
    if (proto === 'https') secure = true;
  }
  res.cookies.set(COOKIE, createSessionToken(u), {
    path: '/',
    httpOnly: true,
    sameSite: 'strict',
    secure,
    maxAge: 7 * 24 * 60 * 60,
  });
}

export function clearSessionCookie(res: NextResponse) {
  res.cookies.set(COOKIE, '', { path: '/', httpOnly: true, sameSite: 'strict', maxAge: 0 });
}

// ---------- permissions ----------

type CapDef = { key: string; label: string };
export const capabilityRegistry: CapDef[] = [
  { key: 'dashboard', label: 'Dashboard ringkasan' },
  { key: 'customers.view', label: 'Lihat pelanggan & detail' },
  { key: 'customers.register', label: 'Register pelanggan baru' },
  { key: 'customers.edit', label: 'Ubah pelanggan & isolir' },
  { key: 'customers.delete', label: 'Hapus pelanggan' },
  { key: 'customers.import', label: 'Impor pelanggan (CSV)' },
  { key: 'invoices.view', label: 'Lihat tagihan' },
  { key: 'invoices.pay', label: 'Terima pembayaran / lunasi tagihan' },
  { key: 'invoices.mass', label: 'Buat tagihan' },
  { key: 'routers.view', label: 'Lihat router' },
  { key: 'routers.manage', label: 'Tambah/ubah/hapus router' },
  { key: 'packages.view', label: 'Lihat paket' },
  { key: 'packages.manage', label: 'Tambah/ubah/hapus paket' },
  { key: 'hotspot.view', label: 'Lihat voucher hotspot' },
  { key: 'hotspot.generate', label: 'Generate / kelola voucher hotspot' },
  { key: 'users.view', label: 'Buka menu Pengguna' },
  { key: 'users.manage', label: 'Kelola pengguna & permission' },
  { key: 'remote.customer', label: 'Remote pelanggan (PPPoE)' },
  { key: 'pppoe.view', label: 'Lihat daftar secret PPPoE' },
  { key: 'topologi.view', label: 'Lihat topologi ODP' },
  { key: 'topologi.manage', label: 'Tambah/ubah/hapus ODP (topologi)' },
  { key: 'unmanaged.view', label: 'Lihat unmanaged device' },
  { key: 'wa.send', label: 'Kirim WA (tagihan/kwitansi)' },
  { key: 'wa.settings', label: 'Pengaturan WA' },
  { key: 'wa.connect', label: 'Sambungkan device (QR)' },
  { key: 'wa.templates', label: 'Template pesan WA' },
  { key: 'wa.logs', label: 'Log pengiriman WA' },
  { key: 'wa.resend', label: 'Kirim ulang pesan WA gagal' },
  { key: 'wa.queue', label: 'Proses antrean WA' },
  { key: 'cron.view', label: 'Lihat cron/scheduler' },
  { key: 'cron.run', label: 'Jalankan & atur cron' },
  { key: 'mikrotik.test', label: 'Tes koneksi MikroTik' },
  { key: 'olt.view', label: 'Lihat daftar OLT' },
  { key: 'olt.manage', label: 'Tambah/ubah/hapus OLT' },
];

export function capabilityLabels() {
  const m: Record<string, string> = {};
  for (const c of capabilityRegistry) m[c.key] = c.label;
  return m;
}

const defaultPermsByRole: Record<string, string[]> = {
  teknisi: ['dashboard','customers.view','customers.register','invoices.view','remote.customer','pppoe.view','topologi.view','topologi.manage','unmanaged.view','hotspot.view','hotspot.generate'],
  admin: ['dashboard','customers.view','customers.register','customers.edit','customers.delete','customers.import','invoices.view','invoices.pay','invoices.mass','routers.view','routers.manage','packages.view','packages.manage','hotspot.view','hotspot.generate','remote.customer','pppoe.view','topologi.view','topologi.manage','unmanaged.view','wa.send','wa.settings','wa.connect','wa.templates','wa.logs','wa.resend','wa.queue','cron.view','cron.run','mikrotik.test','olt.view','olt.manage'],
};

export function permissionDefs() { return capabilityRegistry; }
export function validRoles() { return new Set(['super_admin', 'admin', 'teknisi']); }

export function parsePermissions(role: string, raw: string): Record<string, boolean> {
  const set: Record<string, boolean> = {};
  const r = (raw || '').trim();
  if (!r || r === 'null') {
    for (const k of (defaultPermsByRole[role] || [])) set[k] = true;
    return set;
  }
  try {
    const arr = JSON.parse(r);
    if (Array.isArray(arr)) {
      const labels = capabilityLabels();
      for (const k of arr) if (labels[k]) set[k] = true;
      return set;
    }
  } catch {}
  for (const k of (defaultPermsByRole[role] || [])) set[k] = true;
  return set;
}

export function hasCapability(u: SessionUser | null | undefined, key: string) {
  if (!u) return false;
  if (u.role === 'super_admin') return true;
  if (!u.permissions) return false;
  return !!u.permissions[key];
}

// ---------- router password crypto ----------
// Password router terenkripsi AES-256-GCM (format iv:tag:cipher hex).
//
// Kunci utama:
// - Bila ENCRYPTION_KEY diisi: kunci = SHA256(ENCRYPTION_KEY). Ini jalur yang
//   disarankan agar kunci enkripsi terpisah dari SESSION_SECRET, sehingga
//   SESSION_SECRET dapat dirotasi tanpa membuat password router tak terbaca.
// - Bila ENCRYPTION_KEY kosong: kunci = SHA256(SESSION_SECRET) (perilaku lama,
//   dipertahankan agar data produksi yang sudah ada tetap terbaca). Konsekuensi:
//   mengganti SESSION_SECRET sebelum ENCRYPTION_KEY dipasang membuat password
//   router lama tidak terbaca.
//
// Migrasi data lama (hanya-baca, lalu re-enkripsi otomatis):
// - GOBILL_LEGACY_ROUTER_KEY: bila diisi pemilik dengan nilai kunci lama,
//   kunci itu dipakai HANYA untuk membaca ciphertext lama. Begitu terbaca,
//   password langsung dienkripsi ulang dengan kunci utama dan ditulis balik
//   ke DB, jadi env ini boleh dihapus setelah semua router pernah diakses.
// - Bila ENCRYPTION_KEY baru dipasang, ciphertext lama yang terenkripsi kunci
//   turunan SESSION_SECRET juga dibaca sekali lalu dienkripsi ulang ke kunci
//   ENCRYPTION_KEY dengan cara yang sama. Jangan rotasi SESSION_SECRET
//   sebelum semua router termigrasi.
// Tidak ada kunci fallback yang ditanam di source.
function sha256Key(value: string) { return crypto.createHash('sha256').update(value).digest(); }

function encryptionKey() {
  const dedicated = process.env.ENCRYPTION_KEY || '';
  if (dedicated) {
    if (dedicated.length < 16) throw new Error('ENCRYPTION_KEY terlalu pendek (minimal 16 karakter, disarankan 32+ karakter acak).');
    return sha256Key(dedicated);
  }
  return sha256Key(secret());
}

// Kunci-kunci lama yang hanya boleh dipakai membaca, untuk migrasi satu kali.
function legacyReadKeys(): Buffer[] {
  const keys: Buffer[] = [];
  const legacy = process.env.GOBILL_LEGACY_ROUTER_KEY || '';
  if (legacy) keys.push(sha256Key(legacy));
  // Transisi ke ENCRYPTION_KEY: data lama terenkripsi kunci turunan SESSION_SECRET.
  if (process.env.ENCRYPTION_KEY) keys.push(sha256Key(secret()));
  return keys;
}

export function encryptPassword(pt: string): string {
  if (!pt) return '';
  const iv = crypto.randomBytes(16);
  const cipher = crypto.createCipheriv('aes-256-gcm', encryptionKey(), iv);
  const enc = Buffer.concat([cipher.update(pt, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return iv.toString('hex') + ':' + tag.toString('hex') + ':' + enc.toString('hex');
}

function decryptGCM(key: Buffer, iv: Buffer, tag: Buffer, enc: Buffer): string | null {
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    const out = Buffer.concat([decipher.update(enc), decipher.final()]);
    return out.toString('utf8');
  } catch {
    return null;
  }
}

// Re-enkripsi tulis-balik berjalan di latar belakang karena decryptRouter
// sinkron (dipanggil routerOS()). Update kondisional pada ciphertext lama
// agar tidak menimpa perubahan password yang terjadi bersamaan.
const reencryptInFlight = new Set<string>();
function scheduleReencrypt(routerId: any, oldCiphertext: string, plaintext: string) {
  const id = Number(routerId);
  if (!id || reencryptInFlight.has(oldCiphertext)) return;
  reencryptInFlight.add(oldCiphertext);
  void (async () => {
    try {
      const res = await queryExec(
        'UPDATE routers SET api_password=? WHERE id=? AND api_password=?',
        [encryptPassword(plaintext), id, oldCiphertext],
      );
      if (res.changes > 0) console.log(`[auth] Password router id=${id} dimigrasi ke kunci enkripsi saat ini.`);
    } catch (e) {
      console.error(`[auth] Gagal re-enkripsi password router id=${id}; akan dicoba lagi saat router diakses berikutnya.`, e);
    } finally {
      reencryptInFlight.delete(oldCiphertext);
    }
  })();
}

export function decryptRouter(m: any) {
  if (!m) return m;
  const pw = String(m.api_password || '');
  const parts = pw.split(':');
  const looksEncrypted = parts.length === 3 && parts.every(part => /^[0-9a-fA-F]+$/.test(part) && part.length % 2 === 0);
  if (!looksEncrypted) return { ...m };
  const iv = Buffer.from(parts[0], 'hex');
  const tag = Buffer.from(parts[1], 'hex');
  const enc = Buffer.from(parts[2], 'hex');
  const primary = decryptGCM(encryptionKey(), iv, tag, enc);
  if (primary !== null) return { ...m, api_password: primary, _pw_fallback_key: false };
  for (const key of legacyReadKeys()) {
    const dec = decryptGCM(key, iv, tag, enc);
    if (dec !== null) {
      scheduleReencrypt(m.id, pw, dec);
      return { ...m, api_password: dec, _pw_fallback_key: true };
    }
  }
  throw new Error(
    'Password router tersimpan tidak dapat didekripsi dengan kunci saat ini. ' +
    'Bila password ini terenkripsi kunci lama, isi GOBILL_LEGACY_ROUTER_KEY dengan nilai kunci lama tersebut, restart aplikasi, lalu akses router ini sekali agar password dienkripsi ulang otomatis; setelah semua router termigrasi, hapus GOBILL_LEGACY_ROUTER_KEY. ' +
    'Bila ENCRYPTION_KEY/SESSION_SECRET baru saja diganti, kembalikan nilai sebelumnya atau masukkan ulang password router ini lewat menu Router.',
  );
}
