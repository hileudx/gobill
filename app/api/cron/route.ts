// @ts-nocheck
import { NextResponse } from 'next/server';
import { initDb, saveSetting } from '@/lib/server/db';
import { cronJobDefs, cronRunJob } from '@/lib/server/services';
import { requireRole, isNextResponse } from '@/lib/server/auth';
export const runtime = 'nodejs'; export const dynamic = 'force-dynamic';
export async function POST(req: Request) {
  await initDb();
  const me = await requireRole('super_admin'); if (isNextResponse(me)) return me;
  const b = await req.json().catch(() => ({}));
  if (b.action === 'run' && b.key) {
    const r = await cronRunJob(String(b.key), { force: true });
    return NextResponse.json({ success: r.success, message: r.message || (r.success?'Job selesai.':'Job gagal.'), ...r });
  }
  for (const def of cronJobDefs()) {
    const enabled = b[`cron_${def.key}_enabled`] ? '1' : '0';
    const intervalMin = Math.max(1, Number(b[`cron_${def.key}_interval_min`]||def.defaultInterval));
    await saveSetting(`cron_${def.key}_enabled`, enabled);
    await saveSetting(`cron_${def.key}_interval_min`, String(intervalMin));
  }
  return NextResponse.json({ success:true, message:'Pengaturan cron disimpan.' });
}
