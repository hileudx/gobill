import { NextRequest } from 'next/server';
import { queryExec } from '@/lib/server/db';
import { fail, ok, requireCap } from '@/lib/server/auth';

export async function DELETE(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const u = await requireCap(req, 'routers.manage');
  if (u instanceof Response) return u;
  const { id } = await ctx.params;
  try {
    await queryExec('DELETE FROM routers WHERE id=?', [Number(id)]);
    return ok('Router dihapus.');
  } catch (e) {
    console.error('delete router', e);
    return fail('Gagal menghapus router.', 500);
  }
}
