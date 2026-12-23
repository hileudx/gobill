import { NextRequest } from 'next/server';
import { getSetting } from '@/lib/server/db';
import { json, requireCap } from '@/lib/server/auth';
import { waDefaultTemplate } from '@/lib/server/wa';

export async function GET(req: NextRequest) {
  const u = await requireCap(req, 'wa.templates');
  if (u instanceof Response) return u;
  const cfg: Record<string, string> = {};
  for (const key of ['wa_tpl_tagihan', 'wa_tpl_kwitansi', 'wa_tpl_aktivasi', 'wa_tpl_reminder']) {
    // Samakan dengan fallback saat kirim: setting kosong = template bawaan.
    cfg[key] = (await getSetting(key, '')) || waDefaultTemplate(key);
  }
  cfg.wa_salam_list = (await getSetting('wa_salam_list', '')) || 'Halo\nHai\nAssalamualaikum';
  return json({ success: true, cfg });
}
