// @ts-nocheck
import { NextResponse } from 'next/server';
import { initDb, q1 } from '@/lib/server/db';
import { remoteNatForward, remoteLockActive, remoteLocks } from '@/lib/server/services';
import { requireRole, isNextResponse } from '@/lib/server/auth';
export const runtime = 'nodejs'; export const dynamic = 'force-dynamic';
export async function POST(req: Request) {
  await initDb();
  const me = await requireRole('super_admin','teknisi'); if (isNextResponse(me)) return me;
  const b = await req.json().catch(() => ({}));
  try {
    const { result } = await import('@/lib/server/services').then(async (svc) => {
      // services exports remoteNatForward directly; reuse route logic below via svc helpers if present
      return { result: null, svc };
    });
    // Logic mirrored from legacy: resolve router/target then NAT
    const customerId = Number(b.customer_id||0);
    const usernameIn = String(b.username||'').trim();
    const routerIdIn = Number(b.router_id||0);
    const { q1: qq1 } = await import('@/lib/server/db');
    const { decryptRouter } = await import('@/lib/server/crypto');
    const { RouterOSClient } = await import('@/lib/server/routeros');
    let router, username, targetIp;
    if (customerId > 0) {
      const c = await qq1('SELECT * FROM customers WHERE id=?', customerId);
      if (!c) return NextResponse.json({ success:false, message:'Pelanggan tidak ditemukan.' });
      if (!c.router_id) return NextResponse.json({ success:false, message:'Router pelanggan belum diset.' });
      if (!c.ip) return NextResponse.json({ success:false, message:'IP pelanggan belum tersinkron (pelanggan offline?). Jalankan sinkronisasi dulu.' });
      router = decryptRouter(await qq1('SELECT * FROM routers WHERE id=?', c.router_id));
      if (!router) return NextResponse.json({ success:false, message:'Router tidak ditemukan.' });
      username = c.pppoe_username; targetIp = c.ip;
    } else if (usernameIn && routerIdIn > 0) {
      router = decryptRouter(await qq1('SELECT * FROM routers WHERE id=?', routerIdIn));
      if (!router) return NextResponse.json({ success:false, message:'Router tidak ditemukan.' });
      const api = new RouterOSClient({ host: router.ip_address, port: router.api_port||8728, user: router.api_username, password: router.api_password, timeout: 8000 });
      const ok = await api.connect().catch(() => false);
      if (!ok) { api.disconnect(); return NextResponse.json({ success:false, message:'Gagal konek ke MikroTik '+router.ip_address }); }
      try {
        const active = await api.comm('/ppp/active/print', { '?name': usernameIn });
        const row = (active||[]).find((r:any)=>r && r.name===usernameIn && r.address);
        if (!row) return NextResponse.json({ success:false, message:`Session ${usernameIn} tidak aktif saat ini.` });
        targetIp = row.address;
      } finally { api.disconnect(); }
      username = usernameIn;
    } else return NextResponse.json({ success:false, message:'Parameter tidak valid.' });

    const lock = remoteLockActive(router.id);
    if (lock && lock.user !== me.username) {
      return NextResponse.json({ success:false, locked:true, message:`Router "${router.lokasi_site||router.ip_address}" sedang diremote oleh ${lock.user} untuk pelanggan ${lock.pppoe} sejak ${new Date(lock.since).toLocaleTimeString('id-ID',{hour:'2-digit',minute:'2-digit'})}. Silakan tunggu sampai selesai.`, lock:{ user:lock.user, pppoe:lock.pppoe, since:lock.since } });
    }
    const svc:any = await import('@/lib/server/services');
    const r = await svc.remoteNatForward({ router, username, targetIp });
    remoteLocks.set(router.id, { user: me.username, pppoe: username, since: Date.now() });
    return NextResponse.json({ success:true, message:`Remote aktif: ${r.url} -> ${targetIp}:${r.toPort}`, port:r.port, url:r.url, ip:targetIp, toPort:r.toPort, router_id:router.id });
  } catch (e:any) {
    return NextResponse.json({ success:false, message:'Gagal buat remote: '+(e.message||String(e)) });
  }
}
