import { NextRequest } from 'next/server';
import bcrypt from 'bcryptjs';
import { queryExec, queryOne } from '@/lib/server/db';
import { fail, ok, requireUser, setSessionCookie } from '@/lib/server/auth';

export async function POST(req: NextRequest) {
  const u = await requireUser(req);
  if (u instanceof Response) return u;
  const b = await req.json().catch(() => ({} as any));
  const oldPw = String(b.old_password || b.current_password || '');
  const newPw = String(b.new_password || b.password || '');
  if (!oldPw || !newPw) return fail('Password lama dan baru wajib diisi.', 400);
  if (newPw.length < 6) return fail('Password baru minimal 6 karakter.', 400);
  const row = await queryOne('SELECT password, session_version FROM users WHERE id=?', [(u as any).id]);
  if (!row) return fail('User tidak ditemukan.', 404);
  const match = await bcrypt.compare(oldPw, String(row.password || ''));
  if (!match) return fail('Password lama salah.', 400);
  const hash = await bcrypt.hash(newPw, 10);
  await queryExec("UPDATE users SET password=?, session_version=COALESCE(session_version,0)+1 WHERE id=?", [hash, (u as any).id]);
  const fresh = await queryOne('SELECT id,username,name,role,session_version FROM users WHERE id=?', [(u as any).id]);
  const res = ok('Password berhasil diubah.');
  if (fresh) {
    setSessionCookie(res, req, { id: Number(fresh.id), username: String(fresh.username), name: String(fresh.name), role: String(fresh.role), session_version: Number(fresh.session_version || 0) });
  }
  return res;
}
