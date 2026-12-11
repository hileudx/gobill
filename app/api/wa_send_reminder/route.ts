// @ts-nocheck
import { NextResponse } from 'next/server';
import { initDb, getSetting } from '@/lib/server/db';
import { runReminderJobInternal } from '@/lib/server/services';
import { requireRole, isNextResponse } from '@/lib/server/auth';
export const runtime = 'nodejs'; export const dynamic = 'force-dynamic';
export async function POST(req: Request) {
  await initDb();
  const me = await requireRole('super_admin'); if (isNextResponse(me)) return me;
  const b = await req.json().catch(() => ({}));
  const r = await runReminderJobInternal(Number(b.hari ?? 0), String(b.periode||''));
  if (String(await getSetting('wa_enabled','0')) !== '1') r.message += ' Catatan: gateway WhatsApp NONAKTIF, pesan baru terkirim setelah WA diaktifkan kembali.';
  return NextResponse.json({ success:true, ...r });
}
