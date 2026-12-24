import { NextRequest, NextResponse } from 'next/server';
import { getSetting } from '@/lib/server/db';
import { fail, json, requireCap, sanitizeOperatorMessage } from '@/lib/server/auth';
import { gowaQrLogin, gowaStatus } from '@/lib/server/wa';

export async function GET(req: NextRequest) {
  const u = await requireCap(req, 'wa.connect'); if (u instanceof Response) return u;
  const url = new URL(req.url);
  const action = url.searchParams.get('action') || 'status';
  if (action === 'status') return json({ success:true, mode:'gowa', status:await gowaStatus() });
  if (action === 'logout' || action === 'stop') return json({ success:true,mode:'gowa',message:'Logout/hentikan device dari dashboard GOWA (GoBill hanya memakai API GOWA).' });
  if (action === 'image') {
    const link = url.searchParams.get('qr') || '';
    const base = (await getSetting('wa_api_url','')).replace(/\/+$/,'');
    if (!link || !base) return fail('QR link atau Base URL GOWA kosong.',400);
    let qrUrl: URL, baseUrl: URL;
    try { qrUrl = new URL(link); baseUrl = new URL(base); } catch { return fail('QR link tidak valid.',400); }
    if (qrUrl.origin !== baseUrl.origin) return fail('QR link bukan dari GOWA.',400);
    try {
      const headers: Record<string,string> = {};
      const token = await getSetting('wa_api_token','');
      if (token) headers.Authorization = 'Basic ' + Buffer.from(token).toString('base64');
      const device = await getSetting('wa_device_id','');
      if (device) headers['X-Device-Id'] = device;
      const res = await fetch(qrUrl,{headers,signal:AbortSignal.timeout(20000)});
      if (!res.ok) return fail(`Gagal ambil gambar QR (HTTP ${res.status})`,502);
      return new NextResponse(await res.arrayBuffer(),{headers:{'Content-Type':res.headers.get('content-type') || 'image/png','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
    } catch(e:any) { console.error('[gowa_qr image]', e); return fail('Gagal ambil gambar QR.',502); }
  }
  const result = await gowaQrLogin();
  if (!result.ok) return fail(sanitizeOperatorMessage(result.message || 'Gagal membuat QR.'),502);
  const device = await getSetting('wa_device_id','');
  if (result.already_logged_in) return json({success:true,mode:'gowa',device_id:device || null,already_logged_in:true,message:'Sudah terhubung (sudah login). QR tidak diperlukan.'});
  const qrLink = String(result.qr_link || '');
  return json({success:true,mode:'gowa',device_id:device || null,qr_link:qrLink,qr_duration:result.qr_duration,qr_image_url:'/api/gowa_qr?action=image&qr='+encodeURIComponent(qrLink)});
}
