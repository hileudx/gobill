// @ts-nocheck
import { NextResponse } from 'next/server';
import { initDb } from '@/lib/server/db';
import { processWaQueueInternal } from '@/lib/server/services';
import { requireRole, isNextResponse } from '@/lib/server/auth';
export const runtime = 'nodejs'; export const dynamic = 'force-dynamic';
export async function POST(req: Request) {
  await initDb();
  const me = await requireRole('super_admin'); if (isNextResponse(me)) return me;
  const b = await req.json().catch(() => ({}));
  const r = await processWaQueueInternal({ force: !!b.force });
  return NextResponse.json({ success: r.success, message: r.message, ...r });
}
