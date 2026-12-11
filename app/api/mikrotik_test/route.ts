// @ts-nocheck
import { NextResponse } from 'next/server';
import { initDb, q1, run } from '@/lib/server/db';
import { decryptRouter } from '@/lib/server/crypto';
import { testMikrotik } from '@/lib/server/routeros';
import { requireRole, isNextResponse } from '@/lib/server/auth';
export const runtime = 'nodejs'; export const dynamic = 'force-dynamic';
export async function POST(req: Request) {
  await initDb();
  const me = await requireRole('super_admin'); if (isNextResponse(me)) return me;
  const b = await req.json().catch(() => ({}));
  const routerId = Number(b.router_id||0);
  const router = decryptRouter(await q1('SELECT * FROM routers WHERE id=?', routerId));
  if (!router) return NextResponse.json({ success:false, message:'Router tidak ditemukan' }, { status:404 });
  try {
    const ok = await testMikrotik(router);
    await run("UPDATE routers SET status=?, last_check=datetime('now','localtime') WHERE id=?", ok?'online':'offline', routerId);
    return NextResponse.json({ success: ok, message: ok ? `Konek ke ${router.ip_address} OK` : `Gagal konek ke ${router.ip_address}` });
  } catch (e:any) {
    await run("UPDATE routers SET status='offline', last_check=datetime('now','localtime') WHERE id=?", routerId);
    return NextResponse.json({ success:false, message:'Error: '+(e.message||String(e)) });
  }
}
