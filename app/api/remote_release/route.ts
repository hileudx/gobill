// @ts-nocheck
import { NextResponse } from 'next/server';
import { initDb, q1 } from '@/lib/server/db';
import { decryptRouter } from '@/lib/server/crypto';
import { remoteLocks, remoteLockActive, formatRemoteSince, cleanupRemoteRulesOnRouter } from '@/lib/server/services';
import { requireRole, isNextResponse } from '@/lib/server/auth';
export const runtime = 'nodejs'; export const dynamic = 'force-dynamic';
export async function POST(req: Request) {
  await initDb();
  const me = await requireRole('super_admin','teknisi'); if (isNextResponse(me)) return me;
  const b = await req.json().catch(() => ({}));
  const routerId = Number(b.router_id||0);
  const lock = remoteLockActive(routerId);
  if (lock && lock.user !== me.username && me.role !== 'super_admin') {
    return NextResponse.json({ success:false, locked:true, message:`Remote router ini sedang dipakai ${lock.user} sejak ${formatRemoteSince(lock.since)}. Hanya pemilik lock atau super_admin yang bisa melepasnya.` });
  }
  const router = decryptRouter(await q1('SELECT * FROM routers WHERE id=?', routerId));
  if (!router) return NextResponse.json({ success:false, message:'Router tidak ditemukan.' });
  const removed = await cleanupRemoteRulesOnRouter(router);
  remoteLocks.delete(routerId);
  return NextResponse.json({ success:true, message: removed===null ? 'Lock remote dilepas (router tidak terjangkau untuk membersihkan NAT).' : `Remote selesai. ${removed} rule NAT dihapus, router bebas dipakai.` });
}
