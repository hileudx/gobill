// @ts-nocheck
import { NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { initDb, q1 } from '@/lib/server/db';
import { setSessionCookie } from '@/lib/server/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const attempts = (globalThis as any).__loginAttempts || ((globalThis as any).__loginAttempts = new Map());
if (!(globalThis as any).__loginClearTimer) {
  (globalThis as any).__loginClearTimer = setInterval(() => { attempts.clear(); }, 15 * 60 * 1000);
}

export async function POST(req: Request) {
  await initDb();
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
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

  const u = await q1('SELECT * FROM users WHERE username = ?', (username || '').trim());
  if (u && bcrypt.compareSync(password || '', u.password)) {
    attempts.delete(ip);
    await setSessionCookie({ id: u.id, username: u.username, name: u.name, role: u.role });
    const accept = req.headers.get('accept') || '';
    if (accept.includes('text/html')) return NextResponse.redirect(new URL('/dashboard', req.url));
    return NextResponse.json({ success: true, message: 'Login berhasil.' });
  }
  attempts.set(ip, n + 1);
  return NextResponse.json({ success: false, message: 'Username / password salah.' }, { status: 401 });
}
