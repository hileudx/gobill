import { NextRequest } from 'next/server';
import { fail, json, requireCap } from '@/lib/server/auth';
import { queueReminder } from '@/lib/server/wa';
import { getSetting } from '@/lib/server/db';
export async function POST(req: NextRequest) {
  const u = await requireCap(req,'wa.send'); if (u instanceof Response) return u;
  const b = await req.json().catch(()=>({} as any));
  const days = Math.max(0,Math.min(365,Number(b.hari || 0)));
  let period = String(b.periode || '');
  if (!/^\d{4}-\d{2}$/.test(period)) period='';
  try {
    const out = await queueReminder(days,period);
    return json({success:true,...out});
  } catch(e:any) { return fail(e?.message || 'Gagal membuat antrean reminder.',500); }
}
