import { NextRequest } from 'next/server';
import { json, requireCap } from '@/lib/server/auth';
import { processWaQueue } from '@/lib/server/wa';
export async function POST(req: NextRequest) {
  const u = await requireCap(req,'wa.queue'); if (u instanceof Response) return u;
  const b = await req.json().catch(()=>({} as any));
  return json(await processWaQueue(b.force === true || b.force === 1 || b.force === '1'));
}
