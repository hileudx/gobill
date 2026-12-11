// @ts-nocheck
import { NextResponse } from 'next/server';
import { initDb } from '@/lib/server/db';
import { cronTick } from '@/lib/server/services';
export const runtime = 'nodejs'; export const dynamic = 'force-dynamic';
export const maxDuration = 60;
export async function GET(req: Request) {
  await initDb();
  const secret = process.env.CRON_SECRET || '';
  if (secret && req.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ success:false, message:'Unauthorized' }, { status:401 });
  }
  await cronTick({ force: true, wait: true });
  return NextResponse.json({ success:true, message:'Cron tick selesai.' });
}
