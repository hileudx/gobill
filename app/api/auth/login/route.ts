import { NextRequest } from 'next/server';
import bcrypt from 'bcryptjs';
import { queryOne } from '@/lib/server/db';
import { fail, ok, setSessionCookie } from '@/lib/server/auth';

const dummyHash = bcrypt.hashSync('gobill-dummy-password-bukan-asli', 10);

// Rate-limit login (in-memory, satu instance):
// - Bucket per IP+username dan per IP saja. TIDAK ada bucket per-username
//   global, agar penyerang dari IP lain tidak bisa mengunci akun pemilik sah.
// - Backoff progresif, bukan lockout keras: setelah beberapa kegagalan,
//   percobaan berikutnya harus menunggu jeda yang membesar (dibatasi),
//   dihitung dari kegagalan terakhir. Percobaan yang ditolak backoff tidak
//   memperpanjang jeda. Login sukses membersihkan bucket IP+username.
// - Map dibatasi ukurannya (eviction entri tertua + sapu entri kedaluwarsa).
const WINDOW_MS = 15 * 60 * 1000;
const MAX_BUCKETS = 10000;

type Bucket = { failures: number[] };
const buckets = new Map<string, Bucket>();

function pruneBucket(b: Bucket, now: number) {
  const cut = now - WINDOW_MS;
  b.failures = b.failures.filter(x => x > cut);
}
function getBucket(key: string, create: boolean): Bucket | null {
  let b = buckets.get(key);
  if (b) {
    // Segarkan urutan LRU.
    buckets.delete(key);
    buckets.set(key, b);
    return b;
  }
  if (!create) return null;
  if (buckets.size >= MAX_BUCKETS) {
    const now = Date.now();
    for (const [k, v] of buckets) {
      pruneBucket(v, now);
      if (!v.failures.length) buckets.delete(k);
    }
    while (buckets.size >= MAX_BUCKETS) {
      const oldest = buckets.keys().next().value;
      if (oldest === undefined) break;
      buckets.delete(oldest);
    }
  }
  b = { failures: [] };
  buckets.set(key, b);
  return b;
}

// Jeda wajib (detik) sebelum percobaan berikutnya, berdasarkan jumlah
// kegagalan dalam jendela. freeFailures pertama bebas jeda.
function requiredDelaySec(failures: number, freeFailures: number, capSec: number) {
  if (failures <= freeFailures) return 0;
  return Math.min(capSec, 2 ** (failures - freeFailures - 1) * 5);
}

// Sisa jeda (detik, 0 bila boleh mencoba) untuk satu bucket.
function waitSec(key: string, freeFailures: number, capSec: number) {
  const b = getBucket(key, false);
  if (!b) return 0;
  const now = Date.now();
  pruneBucket(b, now);
  if (!b.failures.length) { buckets.delete(key); return 0; }
  const delay = requiredDelaySec(b.failures.length, freeFailures, capSec);
  if (!delay) return 0;
  const last = b.failures[b.failures.length - 1];
  const remaining = Math.ceil((last + delay * 1000 - now) / 1000);
  return remaining > 0 ? remaining : 0;
}
function recordFailure(keys: string[]) {
  const now = Date.now();
  for (const key of keys) {
    const b = getBucket(key, true)!;
    pruneBucket(b, now);
    b.failures.push(now);
  }
}

function clientIp(req: NextRequest) {
  // Header proxy hanya dipercaya bila TRUST_PROXY=1 (aplikasi di belakang
  // reverse proxy/tunnel tepercaya yang menimpa header ini). Tanpa itu,
  // x-forwarded-for/x-real-ip dapat dipalsukan penyerang untuk memutar bucket.
  if (process.env.TRUST_PROXY === '1') {
    const xff = (req.headers.get('x-forwarded-for') || '').split(',')[0].trim();
    if (xff) return xff.slice(0, 64);
    const xr = (req.headers.get('x-real-ip') || '').trim();
    if (xr) return xr.slice(0, 64);
  }
  return 'unknown';
}

export async function POST(req: NextRequest) {
  try {
    const ip = clientIp(req);
    let username = '';
    let password = '';
    const ct = req.headers.get('content-type') || '';
    if (ct.includes('application/json')) {
      const b = await req.json().catch(() => ({}));
      username = String(b.username || '');
      password = String(b.password || '');
    } else {
      const form = await req.formData();
      username = String(form.get('username') || '');
      password = String(form.get('password') || '');
    }
    username = username.trim();
    const pairKey = `pair:${ip}|${username.toLowerCase().slice(0, 64)}`;
    // IP tak diketahui (tanpa proxy tepercaya): semua klien berbagi kunci
    // 'unknown', jadi bucket IP murni dilewati agar tidak mengunci semua orang;
    // bucket IP+username tetap membatasi tebakan per akun dari sumber yang sama.
    const ipKey = ip === 'unknown' ? null : `ip:${ip}`;
    const wait = Math.max(
      waitSec(pairKey, 3, 120),
      ipKey ? waitSec(ipKey, 10, 300) : 0,
    );
    if (wait > 0) {
      const res = fail(`Terlalu banyak percobaan login gagal. Coba lagi dalam ${wait} detik.`, 429);
      res.headers.set('Retry-After', String(wait));
      return res;
    }
    const failureKeys = ipKey ? [pairKey, ipKey] : [pairKey];

    const row = await queryOne('SELECT * FROM users WHERE username=?', [username]);
    if (!row) {
      await bcrypt.compare(password, dummyHash);
      recordFailure(failureKeys);
      return fail('Username / password salah.', 401);
    }
    const match = await bcrypt.compare(password, String(row.password || ''));
    if (!match) {
      recordFailure(failureKeys);
      return fail('Username / password salah.', 401);
    }
    buckets.delete(pairKey);
    const u = { id: Number(row.id), username: String(row.username), name: String(row.name), role: String(row.role), session_version: Number(row.session_version || 0) };
    const accept = req.headers.get('accept') || '';
    if (accept.includes('text/html') && !ct.includes('application/json')) {
      const { NextResponse } = await import('next/server');
      const nres = NextResponse.redirect(new URL('/dashboard', req.url), 302);
      setSessionCookie(nres, req, u);
      return nres;
    }
    const res = ok('Login berhasil.');
    setSessionCookie(res, req, u);
    return res;
  } catch (e: any) {
    console.error('login error', e);
    return fail('Terjadi kesalahan server.', 500);
  }
}
