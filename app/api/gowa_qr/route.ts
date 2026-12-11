// @ts-nocheck
import { NextResponse } from 'next/server';
import { initDb, getSetting } from '@/lib/server/db';
import { waGatewayMode, waGowaBase, waHeaders, waGowaQrLogin } from '@/lib/server/services';
import { startBaileys, stopBaileys, logoutBaileys, getBaileysStatus, getBaileysQr } from '@/lib/server/wa_baileys';
import { requireRole, isNextResponse } from '@/lib/server/auth';
export const runtime = 'nodejs'; export const dynamic = 'force-dynamic';
export async function GET(req: Request) {
  await initDb();
  const me = await requireRole('super_admin'); if (isNextResponse(me)) return me;
  const url = new URL(req.url);
  const action = url.searchParams.get('action') || 'status';
  const mode = await waGatewayMode();
  if (mode === 'baileys') {
    if (action === 'start') {
      const r = await startBaileys();
      const qr = getBaileysQr();
      return NextResponse.json({ success: r.ok, mode:'baileys', message: r.message||getBaileysStatus().message, status: getBaileysStatus(), qr_image_url: qr.dataUrl ? ('/api/gowa_qr?action=image&t='+Date.now()) : null });
    }
    if (action === 'logout') { const r = await logoutBaileys(); return NextResponse.json({ success:true, mode:'baileys', message:r.message, status:getBaileysStatus() }); }
    if (action === 'stop') { await stopBaileys(); return NextResponse.json({ success:true, mode:'baileys', message:'Gateway dihentikan.', status:getBaileysStatus() }); }
    if (action === 'image') {
      const qr = getBaileysQr();
      if (!qr.dataUrl) return NextResponse.json({ success:false, message:'QR belum tersedia. Klik "Buat QR / Hubungkan".' }, { status:404 });
      const buf = Buffer.from(String(qr.dataUrl).split(',')[1]||'', 'base64');
      return new NextResponse(buf, { headers: { 'Content-Type':'image/png', 'Cache-Control':'no-store' } });
    }
    const qr = getBaileysQr();
    return NextResponse.json({ success:true, mode:'baileys', status:getBaileysStatus(), qr_image_url: qr.dataUrl ? ('/api/gowa_qr?action=image&t='+Date.now()) : null });
  }
  // GOWA
  if (action === 'image') {
    let qr = String(url.searchParams.get('qr')||'').trim();
    if (!qr) return NextResponse.json({ success:false, message:'QR link kosong.' }, { status:400 });
    const base = await waGowaBase();
    if (!/^https?:\/\//i.test(qr)) qr = base + '/' + qr.replace(/^\/+/,'');
    try {
      const baseScheme = new URL(base).protocol;
      const qrUrl = new URL(qr);
      if (baseScheme === 'https:' && qrUrl.protocol === 'http:') qrUrl.protocol = 'https:';
      qr = qrUrl.toString();
    } catch {}
    if (!base || !qr.startsWith(base+'/')) return NextResponse.json({ success:false, message:'QR link bukan dari GOWA.' }, { status:400 });
    try {
      const resp = await fetch(qr, { headers: await waHeaders(true) });
      const buf = Buffer.from(await resp.arrayBuffer());
      if (!resp.ok) return NextResponse.json({ success:false, message:'Gagal ambil gambar QR (HTTP '+resp.status+')' }, { status:502 });
      return new NextResponse(buf, { headers: { 'Content-Type': resp.headers.get('content-type')||'image/png', 'Cache-Control':'no-store' } });
    } catch (e:any) { return NextResponse.json({ success:false, message:'Gagal ambil gambar QR: '+e.message }, { status:502 }); }
  }
  const r = await waGowaQrLogin();
  if (!r.ok) return NextResponse.json({ success:false, message:r.message }, { status:502 });
  const d = r.data;
  return NextResponse.json({ success:true, mode:'gowa', device_id:d.device_id||null, qr_link:d.qr_link, qr_duration:d.qr_duration||0, qr_image_url:'/api/gowa_qr?action=image&qr='+encodeURIComponent(d.qr_link) });
}
