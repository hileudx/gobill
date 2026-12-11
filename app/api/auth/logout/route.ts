import { NextResponse } from 'next/server';
import { clearSessionCookie } from '@/lib/server/session';
export const runtime = 'nodejs';
export async function GET(req: Request) {
  await clearSessionCookie();
  return NextResponse.redirect(new URL('/login', req.url));
}
export async function POST(req: Request) {
  await clearSessionCookie();
  const accept = req.headers.get('accept') || '';
  if (accept.includes('text/html')) return NextResponse.redirect(new URL('/login', req.url));
  return NextResponse.json({ success: true, message: 'Logout berhasil.' });
}
