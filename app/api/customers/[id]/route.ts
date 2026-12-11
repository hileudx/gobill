// @ts-nocheck
import { NextResponse } from 'next/server';
import { initDb, run } from '@/lib/server/db';
import { requireRole, isNextResponse } from '@/lib/server/auth';
export const runtime = 'nodejs'; export const dynamic = 'force-dynamic';
export async function DELETE(_req: Request, { params }: any) {
  await initDb();
  const me = await requireRole('super_admin'); if (isNextResponse(me)) return me;
  const { id } = await params;
  await run('DELETE FROM customers WHERE id=?', Number(id));
  return NextResponse.json({ success:true, message:'Pelanggan berhasil dihapus.' });
}
