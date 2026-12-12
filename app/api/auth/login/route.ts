// @ts-nocheck
import { NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { initDb, q1 } from '@/lib/server/db';
import { setSessionCookie } from '@/lib/server/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const attempts = (globalThis as any).__loginAttempts || ((globalThis as any).__loginAttempts = new Map());
const attemptsUser = (globalThis as any).__loginAttemptsUser || ((globalThis as any).__loginAttemptsUser = new Map());
// x-forwarded-for HANYA dipercaya bila TRUST_PROXY=1 (deployment di belakang proxy yang menimpa header ini).
// Tanpa itu, header bebas dipalsu klien -> rate-limit tak berguna. IP asli pertama: x-real-ip (umumnya diset proxy), terakhir fallback 'unknown' (satu bucket bersama = fail-safe ketat).
function clientIp(req: Request): string {
  if (process.env.TRUST_PROXY === '1') {
    const xf = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
    if (xf) return xf;
  }
  return req.headers.get('x-real-ip')?.trim() || 'unknown';
}
if (!(globalThis as any).__loginClearTimer) {
  (globalThis as any).__loginClearTimer = setInterval(() => { attempts.clear(); }, 15 * 60 * 1000);
}

export async function POST(req: Request) {
  await initDb();
  const ip = clientIp(req);
  const n = attempts.get(ip) || 0;
  if (n >= 5) return NextResponse.json({ success: false, message: 'Terlalu banyak percobaan login. Coba lagi 15 menit.' }, { status: 429 });

  let username = '', password = '';
  try {
    const ct = req.headers.get('content-type') || '';
    if (ct.includes('application/json')) {
      const j = await req.json().catch(() => ({}));
      username = String(j.username || ''); password = String(j.password || '');
    } else {
      const fd = await req.formData().catch(() => null);
      if (fd) { username = String(fd.get('username') || ''); password = String(fd.get('password') || ''); }
      else { const body: any = await req.json().catch(() => ({})); username = String(body.username || ''); password = String(body.password || ''); }
    }
  } catch {}

  const unameKey = 'u:' + (username || '').trim().toLowerCase();
  if ((attemptsUser.get(unameKey) || 0) >= 5) return NextResponse.json({ success: false, message: 'Terlalu banyak percobaan login untuk akun ini. Coba lagi 15 menit.' }, { status: 429 });
  const u = await q1('SELECT * FROM users WHERE username = ?', (username || '').trim());
  if (u && bcrypt.compareSync(password || '', u.password)) {
    attempts.delete(ip);
    attemptsUser.delete(unameKey);
    await setSessionCookie({ id: u.id, username: u.username, name: u.name, role: u.role });
    const accept = req.headers.get('accept') || '';
    if (accept.includes('text/html')) return NextResponse.redirect(new URL('/dashboard', req.url));
    return NextResponse.json({ success: true, message: 'Login berhasil.' });
  }
  attempts.set(ip, n + 1);
  attemptsUser.set(unameKey, (attemptsUser.get(unameKey) || 0) + 1);
  return NextResponse.json({ success: false, message: 'Username / password salah.' }, { status: 401 });
}
