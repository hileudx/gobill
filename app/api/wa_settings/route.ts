import { NextRequest } from 'next/server';
import { saveSetting } from '@/lib/server/db';
import { fail, json, ok, requireCap } from '@/lib/server/auth';
import { normalizeWaPhone, sendWa } from '@/lib/server/wa';

export async function POST(req: NextRequest) {
  const u = await requireCap(req, 'wa.settings'); if (u instanceof Response) return u;
  const b = await req.json().catch(()=>({} as any));
  if (b.action === 'test' || b.aksi === 'test') {
    const phone = normalizeWaPhone(String(b.test_target || ''));
    if (!phone) return fail('Nomor tes tidak valid.',400);
    const result = await sendWa(0,'tes',phone,'Tes gateway WA GoBill: pesan ini menandakan konfigurasi benar.');
    return json({ success:result.ok, message:result.message });
  }
  const defaults: Record<string,string> = {
    wa_enabled:b.wa_enabled?'1':'0', wa_api_url:String(b.wa_api_url || 'http://127.0.0.1:3000').trim(),
    wa_device_id:String(b.wa_device_id || '').trim(),
    wa_delay_detik:String(Math.max(0,Number(b.wa_delay_detik ?? 15)||0)),
    wa_jitter_detik:String(Math.max(0,Number(b.wa_jitter_detik ?? 10)||0)),
    wa_max_per_run:String(Math.max(1,Number(b.wa_max_per_run ?? 20)||20)),
    wa_jam_mulai:String(b.wa_jam_mulai || '07:00'), wa_jam_selesai:String(b.wa_jam_selesai || '21:00'),
    wa_public_base:String(b.wa_public_base || '').trim(), wa_kwitansi_image:b.wa_kwitansi_image?'1':'0', wa_mode:'gowa',
  };
  try {
    for (const [key,value] of Object.entries(defaults)) await saveSetting(key,value);
    // GET /api/wa/settings/data tidak mengirim token utuh, jadi form
    // mengirim kosong bila token tidak diubah: kosong = pertahankan yang
    // tersimpan, terisi = ganti. (Token tidak bisa dikosongkan dari UI.)
    const token = String(b.wa_api_token || '').trim();
    if (token) await saveSetting('wa_api_token',token);
    return ok('Pengaturan WA disimpan.');
  } catch(e:any) { console.error(e); return fail(`Gagal menyimpan pengaturan WA: ${e?.message || e}`,500); }
}
