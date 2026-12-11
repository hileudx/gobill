// @ts-nocheck
import { NextResponse } from 'next/server';
import { initDb, q1, run } from '@/lib/server/db';
import { requireRole, isNextResponse } from '@/lib/server/auth';
export const runtime = 'nodejs'; export const dynamic = 'force-dynamic';
export async function DELETE(_req: Request, { params }: any) {
  await initDb();
  const me = await requireRole('super_admin'); if (isNextResponse(me)) return me;
  const { id } = await params;
  const tid = Number(id);
  if (tid === me.id) return NextResponse.json({ success:false, message:'Tidak bisa menghapus akun yang sedang login.' }, { status:400 });
  const target = await q1('SELECT id, username FROM users WHERE id=?', tid);
  if (!target) return NextResponse.json({ success:false, message:'User tidak ditemukan.' }, { status:404 });
  await run('DELETE FROM users WHERE id=?', tid);
  return NextResponse.json({ success:true, message:`User ${target.username} dihapus.` });
}
