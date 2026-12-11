// @ts-nocheck
import { NextResponse } from 'next/server';
import { initDb, q1 } from '@/lib/server/db';
import { decryptRouter } from '@/lib/server/crypto';
import { RouterOSClient } from '@/lib/server/routeros';
import { requireRole, isNextResponse } from '@/lib/server/auth';
export const runtime = 'nodejs'; export const dynamic = 'force-dynamic';
export async function GET(req: Request) {
  await initDb();
  const me = await requireRole('super_admin','teknisi'); if (isNextResponse(me)) return me;
  const routerId = Number(new URL(req.url).searchParams.get('router_id')||0);
  const router = decryptRouter(await q1('SELECT * FROM routers WHERE id=?', routerId));
  if (!router) return NextResponse.json({ success:false, message:'Router tidak ditemukan.' });
  const api = new RouterOSClient({ host: router.ip_address, port: router.api_port||8728, user: router.api_username, password: router.api_password, timeout: 8000 });
  const ok = await api.connect().catch(() => false);
  if (!ok) { api.disconnect(); return NextResponse.json({ success:false, message:'Gagal konek ke MikroTik '+router.ip_address }); }
  try {
    const rows = await api.comm('/ppp/secret/print');
    const secrets = (rows||[]).filter((r:any)=>r && r.name).map((r:any)=>({ name:r.name, service:r.service||'', profile:r.profile||'', remoteAddress:r['remote-address']||'' }));
    secrets.sort((a:any,b:any)=>a.name.localeCompare(b.name));
    return NextResponse.json({ success:true, secrets });
  } catch (e:any) {
    return NextResponse.json({ success:false, message:'Gagal ambil /ppp/secret: '+(e.message||String(e)) });
  } finally { api.disconnect(); }
}
