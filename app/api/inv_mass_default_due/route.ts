// @ts-nocheck
import { NextResponse } from 'next/server';
import { initDb, saveSetting } from '@/lib/server/db';
import { requireRole, isNextResponse } from '@/lib/server/auth';
export const runtime = 'nodejs'; export const dynamic = 'force-dynamic';
export async function POST(req: Request) {
  await initDb();
  const me = await requireRole('super_admin'); if (isNextResponse(me)) return me;
  const b = await req.json().catch(() => ({}));
  const tgl = Math.min(28, Math.max(1, Number(b.batas_tgl)||11));
  await saveSetting('batas_bayar_tgl', String(tgl));
  return NextResponse.json({ success:true, message:`Tanggal jatuh tempo default disimpan: setiap tanggal ${tgl}.` });
}
