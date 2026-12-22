import { NextRequest } from 'next/server';
import { queryExec } from '@/lib/server/db';
import { clearSessionCookie, fail, getSessionFromRequest, ok } from '@/lib/server/auth';

async function doLogout(req: NextRequest) {
  try {
    const u = getSessionFromRequest(req);
    if (u) {
      try {
        await queryExec('UPDATE users SET session_version=COALESCE(session_version,0)+1 WHERE id=? AND COALESCE(session_version,0)=?', [u.id, u.session_version || 0]);
      } catch (e) {
        console.error('[auth] gagal mencabut sesi logout', e);
        return fail('Gagal logout. Silakan coba lagi.', 500);
      }
    }
    const accept = req.headers.get('accept') || '';
    if (req.method === 'GET' || accept.includes('text/html')) {
      const { NextResponse } = await import('next/server');
      const res = NextResponse.redirect(new URL('/login', req.url), 302);
      clearSessionCookie(res);
      return res;
    }
    const res = ok('Logout berhasil.');
    clearSessionCookie(res);
    return res;
  } catch (e) {
    console.error('logout error', e);
    return fail('Terjadi kesalahan server.', 500);
  }
}

export async function POST(req: NextRequest) { return doLogout(req); }
export async function GET(req: NextRequest) { return doLogout(req); }
