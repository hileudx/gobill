import { NextRequest } from 'next/server';
import { json, fail, ok, requireCap } from '@/lib/server/auth';
import { runCronJob, saveCronSettings } from '@/lib/server/cron';
import { retrySyncJob } from '@/lib/server/sync';
export async function POST(req: NextRequest) {
  const u = await requireCap(req,'cron.run'); if (u instanceof Response) return u;
  const body = await req.json().catch(()=>({} as any));
  if (body.action === 'retry_sync') {
    try {
      const result = await retrySyncJob(Number(body.job_id || 0));
      return json({success:result.success !== false,message:result.message || 'Retry selesai.',...result});
    } catch(e:any) { return json({success:false,message:e?.message || 'Retry gagal.'}); }
  }
  if (body.action === 'run') {
    try {
      const result = await runCronJob(String(body.key || ''));
      return json({success:true,message:result.message || 'Job selesai.',...result});
    } catch(e:any) { return json({success:false,message:e?.message === 'Job sedang berjalan.' ? e.message : e?.message || 'Job gagal.'}); }
  }
  try { await saveCronSettings(body); return ok('Pengaturan cron disimpan.'); }
  catch(e:any) { return fail(`Gagal menyimpan pengaturan cron: ${e?.message || e}`,500); }
}
