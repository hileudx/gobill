import { NextRequest } from 'next/server';
import { json, fail, ok, requireCap, serverError } from '@/lib/server/auth';
import { runCronJob, saveCronSettings } from '@/lib/server/cron';
import { retrySyncJob } from '@/lib/server/sync';
export async function POST(req: NextRequest) {
  const u = await requireCap(req,'cron.run'); if (u instanceof Response) return u;
  const body = await req.json().catch(()=>({} as any));
  if (body.action === 'retry_sync') {
    try {
      const result = await retrySyncJob(Number(body.job_id || 0));
      return json({...result,success:result.success !== false,message:result.message || 'Retry selesai.'});
    } catch(e:any) { return serverError('[cron retry_sync]', e, 'Retry gagal.'); }
  }
  if (body.action === 'run') {
    try {
      const result = await runCronJob(String(body.key || ''));
      return json({...result,success:(result as any).success ?? true,message:result.message || 'Job selesai.'});
    } catch(e:any) {
      // Pesan operator yang aman dipertahankan; sisanya generik (detail
      // hanya di log server).
      if (e?.message === 'Job sedang berjalan.') return fail(e.message, 409);
      if (e?.message === 'Job tidak ditemukan.') return fail(e.message, 400);
      return serverError('[cron run]', e, 'Job gagal.');
    }
  }
  try { await saveCronSettings(body); return ok('Pengaturan cron disimpan.'); }
  catch(e:any) { return serverError('[cron save]', e, 'Gagal menyimpan pengaturan cron.'); }
}
