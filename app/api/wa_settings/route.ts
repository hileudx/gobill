// @ts-nocheck
import { NextResponse } from 'next/server';
import { initDb, saveSetting } from '@/lib/server/db';
import { waSend } from '@/lib/server/services';
import { startBaileys } from '@/lib/server/wa_baileys';
import { waNormalizePhone } from '@/lib/server/helpers';
import { requireRole, isNextResponse } from '@/lib/server/auth';
export const runtime = 'nodejs'; export const dynamic = 'force-dynamic';
export async function POST(req: Request) {
  await initDb();
  const me = await requireRole('super_admin'); if (isNextResponse(me)) return me;
  const b = await req.json().catch(() => ({}));
  if (b.aksi === 'test') {
    const to = waNormalizePhone(b.test_target||'');
    if (!to) return NextResponse.json({ success:false, message:'Nomor tes tidak valid.' }, { status:400 });
    const r = await waSend(to, 'Tes gateway WA GoBill: pesan ini menandakan konfigurasi benar.', null, 'tes');
    return NextResponse.json({ success: r.ok, message: r.message });
  }
  const mode = (String(b.wa_gateway_mode||'baileys') === 'gowa') ? 'gowa' : 'baileys';
  await saveSetting('wa_gateway_mode', mode);
  await saveSetting('wa_enabled', b.wa_enabled ? '1' : '0');
  await saveSetting('wa_api_url', String(b.wa_api_url||'').trim().replace(/\/+$/,''));
  await saveSetting('wa_api_token', String(b.wa_api_token||'').trim());
  await saveSetting('wa_device_id', String(b.wa_device_id||'').trim());
  await saveSetting('wa_delay_detik', String(Math.max(0, Number(b.wa_delay_detik||15))));
  await saveSetting('wa_jitter_detik', String(Math.max(0, Number(b.wa_jitter_detik||10))));
  await saveSetting('wa_max_per_run', String(Math.max(1, Number(b.wa_max_per_run||20))));
  await saveSetting('wa_jam_mulai', String(b.wa_jam_mulai||'07:00'));
  await saveSetting('wa_jam_selesai', String(b.wa_jam_selesai||'21:00'));
  await saveSetting('wa_public_base', String(b.wa_public_base||'').trim().replace(/\/+$/,''));
  await saveSetting('wa_kwitansi_image', b.wa_kwitansi_image ? '1' : '0');
  if (mode === 'baileys' && b.wa_enabled) startBaileys().catch(()=>{});
  return NextResponse.json({ success:true, message:'Pengaturan WA disimpan.' });
}
