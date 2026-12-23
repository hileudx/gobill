import { NextRequest } from 'next/server';
import { getSetting, queryOne } from '@/lib/server/db';
import { json, requireCap } from '@/lib/server/auth';
import { gowaStatus } from '@/lib/server/wa';

export async function GET(req: NextRequest) {
  const u = await requireCap(req, 'wa.settings');
  if (u instanceof Response) return u;
  const status = await gowaStatus();
  const pendingRow = await queryOne("SELECT COUNT(*) as c FROM wa_queue WHERE status='pending'");
  return json({
    success: true,
    cfg: {
      enabled: (await getSetting('wa_enabled', '0')) === '1',
      url: await getSetting('wa_api_url', 'http://127.0.0.1:3000'),
      // Token tidak pernah dikirim utuh ke browser. Form mengirim token
      // kosong bila tidak diubah, dan POST /api/wa_settings mempertahankan
      // token tersimpan dalam kasus itu (lihat has_token untuk statusnya).
      token: '',
      has_token: !!(await getSetting('wa_api_token', '')),
      device: await getSetting('wa_device_id', ''),
      delay: Number(await getSetting('wa_delay_detik', '15')) || 0,
      jitter: Number(await getSetting('wa_jitter_detik', '10')) || 0,
      maxrun: Number(await getSetting('wa_max_per_run', '20')) || 20,
      mulai: await getSetting('wa_jam_mulai', '07:00'),
      selesai: await getSetting('wa_jam_selesai', '21:00'),
      public_base: await getSetting('wa_public_base', ''),
      img: (await getSetting('wa_kwitansi_image', '1')) === '1',
    },
    gatewayStatus: { ok: status.ok, connected: status.connected, message: status.message },
    pending: Number(pendingRow?.c || 0),
  });
}
