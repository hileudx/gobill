import { NextRequest } from 'next/server';
import { saveSetting } from '@/lib/server/db';
import { fail, ok, requireCap } from '@/lib/server/auth';
export async function POST(req: NextRequest) {
  const u = await requireCap(req, 'wa.templates'); if (u instanceof Response) return u;
  const b = await req.json().catch(()=>({} as any));
  try {
    for (const key of ['wa_tpl_tagihan','wa_tpl_kwitansi','wa_tpl_aktivasi','wa_tpl_reminder','wa_salam_list']) {
      await saveSetting(key,String(b[key] || '').trim());
    }
    return ok('Template pesan disimpan.');
  } catch(e:any) { console.error(e); return fail(`Gagal menyimpan template: ${e?.message || e}`,500); }
}
