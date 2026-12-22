import { NextRequest } from 'next/server';
import bcrypt from 'bcryptjs';
import { queryOne } from '@/lib/server/db';
import { fail, ok, setSessionCookie } from '@/lib/server/auth';

const dummyHash = bcrypt.hashSync('gobill-dummy-password-bukan-asli', 10);

type Attempt = { t: number[] };
const attempts = { ips: new Map<string, number[]>(), users: new Map<string, number[]>() };
function prune(arr: number[]) { const cut = Date.now() - 15 * 60 * 1000; return arr.filter(x => x > cut); }
function over(key: string, isIp: boolean) {
  const m = isIp ? attempts.ips : attempts.users;
  const v = prune(m.get(key) || []);
  m.set(key, v);
  return v.length >= 5;
}
function record(ipKey: string, userKey: string) {
  attempts.ips.set(ipKey, [...prune(attempts.ips.get(ipKey) || []), Date.now()]);
  attempts.users.set(userKey, [...prune(attempts.users.get(userKey) || []), Date.now()]);
}
function clear(ipKey: string, userKey: string) { attempts.ips.delete(ipKey); attempts.users.delete(userKey); }

function clientIp(req: NextRequest) {
  if (process.env.TRUST_PROXY === '1') {
    const xff = req.headers.get('x-forwarded-for');
    if (xff) return xff.split(',')[0].trim();
  }
  const xr = (req.headers.get('x-real-ip') || '').trim();
  if (xr) return xr;
  return 'unknown';
}
function hashKey(s: string) { return require('node:crypto').createHash('sha256').update(s).digest('hex').slice(0, 16); }

export async function POST(req: NextRequest) {
  try {
    const ip = clientIp(req);
    const ipKey = 'ip:' + hashKey(ip + '|' + ip);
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
    const userKey = 'u:' + username.toLowerCase();
    if (over(ipKey, true)) return fail('Terlalu banyak percobaan login. Coba lagi 15 menit.', 429);
    if (over(userKey, false)) return fail('Terlalu banyak percobaan login untuk akun ini. Coba lagi 15 menit.', 429);

    const row = await queryOne('SELECT * FROM users WHERE username=?', [username]);
    if (!row) {
      await bcrypt.compare(password, dummyHash);
      record(ipKey, userKey);
      return fail('Username / password salah.', 401);
    }
    const match = await bcrypt.compare(password, String(row.password || ''));
    if (!match) {
      record(ipKey, userKey);
      return fail('Username / password salah.', 401);
    }
    clear(ipKey, userKey);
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
