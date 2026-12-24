import { NextRequest } from 'next/server';
import { queryExec, queryOne } from '@/lib/server/db';
import bcrypt from 'bcryptjs';
import { fail, ok, requireCap } from '@/lib/server/auth';

export async function DELETE(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const me = await requireCap(req, 'users.manage');
  if (me instanceof Response) return me;
  const { id } = await ctx.params;
  const targetId = Number(id);
  if (!targetId) return fail('ID tidak valid.', 400);
  if (targetId === (me as any).id) return fail('Tidak bisa menghapus akun sendiri.', 400);
  const body = await req.json().catch(() => ({}));
  const actorRow = await queryOne('SELECT password FROM users WHERE id=?', [(me as any).id]);
  if (!actorRow || !(await bcrypt.compare(String(body?.current_password || ''), String(actorRow.password || '')))) {
    return fail('Password Anda saat ini tidak sesuai. Menghapus pengguna wajib konfirmasi password Anda.', 400);
  }
  const target = await queryOne('SELECT id, role FROM users WHERE id=?', [targetId]);
  if (!target) return fail('User tidak ditemukan.', 404);
  if (String(target.role) === 'super_admin' && (me as any).role !== 'super_admin') {
    return fail('Hanya Super Admin yang dapat mengelola akun Super Admin.', 403);
  }
  if (String(target.role) === 'super_admin') {
    const c = await queryOne("SELECT COUNT(*) as c FROM users WHERE role='super_admin'");
    if (Number(c?.c || 0) <= 1) return fail('Super Admin terakhir tidak dapat dihapus.', 400);
  }
  await queryExec('DELETE FROM users WHERE id=?', [targetId]);
  return ok('User dihapus.');
}
