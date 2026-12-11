// @ts-nocheck
import { NextResponse } from 'next/server';
import { initDb, saveSetting } from '@/lib/server/db';
import { requireRole, isNextResponse } from '@/lib/server/auth';
export const runtime = 'nodejs'; export const dynamic = 'force-dynamic';
export async function POST(req: Request) {
  await initDb();
  const me = await requireRole('super_admin'); if (isNextResponse(me)) return me;
  const b = await req.json().catch(() => ({}));
  await saveSetting('wa_tpl_tagihan', String(b.wa_tpl_tagihan||'').trim());
  await saveSetting('wa_tpl_kwitansi', String(b.wa_tpl_kwitansi||'').trim());
  await saveSetting('wa_tpl_aktivasi', String(b.wa_tpl_aktivasi||'').trim());
  await saveSetting('wa_tpl_reminder', String(b.wa_tpl_reminder||'').trim());
  await saveSetting('wa_salam_list', String(b.wa_salam_list||'').trim());
  return NextResponse.json({ success:true, message:'Template pesan disimpan.' });
}
