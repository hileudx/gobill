// @ts-nocheck
import 'server-only';
import { cookies, headers } from 'next/headers';
import crypto from 'node:crypto';

const SECRET = process.env.SESSION_SECRET || '';
if (!SECRET) console.error('[SECURITY] SESSION_SECRET belum diset — sesi TIDAK aman. Set env SESSION_SECRET sebelum production!');
export const COOKIE_NAME = 'gobill_session';

export type SessionUser = { id: number; username: string; name: string; role: string };

function sign(payload: string) {
  return crypto.createHmac('sha256', SECRET).update(payload).digest('hex');
}

export function createSessionToken(user: SessionUser): string {
  const payload = Buffer.from(JSON.stringify({ user, exp: Date.now() + 1000 * 60 * 60 * 24 * 7 })).toString('base64url');
  return `${payload}.${sign(payload)}`;
}

export function verifySessionToken(token: string | undefined | null): SessionUser | null {
  if (!token) return null;
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return null;
  const expected = sign(payload);
  try {
    if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  } catch { return null; }
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString());
    if (!data.exp || data.exp < Date.now()) return null;
    return data.user as SessionUser;
  } catch { return null; }
}

export async function getCurrentUser(): Promise<SessionUser | null> {
  const jar = await cookies();
  return verifySessionToken(jar.get(COOKIE_NAME)?.value);
}

export async function setSessionCookie(user: SessionUser) {
  const jar = await cookies();
  // Secure cookies are dropped by browsers on plain HTTP (localhost/LAN IP),
  // which made login bounce back to /login. Only set Secure on HTTPS.
  let secure = process.env.COOKIE_SECURE === 'true' || process.env.COOKIE_SECURE === '1';
  if (!secure) {
    try {
      const h = await headers();
      const proto = (h.get('x-forwarded-proto') || '').split(',')[0].trim();
      secure = proto === 'https';
    } catch {}
  }
  jar.set(COOKIE_NAME, createSessionToken(user), {
    httpOnly: true, sameSite: 'strict', path: '/',
    secure,
    maxAge: 60 * 60 * 24 * 7,
  });
}

export async function clearSessionCookie() {
  const jar = await cookies();
  jar.delete(COOKIE_NAME);
}
