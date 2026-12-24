import { NextRequest } from 'next/server';
import { queryExec } from '@/lib/server/db';
import { fail, ok, requireCap, serverError } from '@/lib/server/auth';
export async function DELETE(req: NextRequest, ctx:{params:Promise<{id:string}>}) {
  const u = await requireCap(req, 'olt.manage'); if (u instanceof Response) return u;
  const { id } = await ctx.params;
  const n = Number(id);
  if (!Number.isInteger(n) || n <= 0) return fail('ID tidak valid.', 400);
  try {
    // Tidak ada tabel yang mereferensikan olts (tidak ada olt_id), jadi
    // cukup cek changes: ID tak ada -> 404, bukan sukses palsu.
    const res = await queryExec('DELETE FROM olts WHERE id=?',[n]);
    if (!res.changes) return fail('OLT tidak ditemukan.', 404);
    return ok('OLT dihapus.');
  } catch (e) {
    return serverError('[olts delete]', e, 'Gagal menghapus OLT.');
  }
}
