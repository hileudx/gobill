import { NextRequest } from 'next/server';
import { queryExec } from '@/lib/server/db';
import { fail, ok, requireCap } from '@/lib/server/auth';
export async function DELETE(req: NextRequest, ctx:{params:Promise<{id:string}>}) {
  const u = await requireCap(req, 'olt.manage'); if (u instanceof Response) return u;
  const { id } = await ctx.params;
  await queryExec('DELETE FROM olts WHERE id=?',[Number(id)]);
  return ok('OLT dihapus.');
}
