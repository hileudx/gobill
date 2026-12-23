import { NextRequest } from 'next/server';
import { json, requireCap } from '@/lib/server/auth';
import { getCronData } from '@/lib/server/cron';

export async function GET(req: NextRequest) {
  const u = await requireCap(req, 'cron.view');
  if (u instanceof Response) return u;
  return json(await getCronData());
}
