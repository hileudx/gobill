import { NextRequest } from 'next/server';
import { saveSetting } from '@/lib/server/db';
import { fail, ok, requireCap, serverError } from '@/lib/server/auth';

export async function POST(req: NextRequest) {
  const u = await requireCap(req, 'invoices.mass');
  if (u instanceof Response) return u;
  const b = await req.json().catch(() => ({} as any));
  let day = Number(b.batas_tgl || 11);
  if (!Number.isFinite(day)) day = 11;
  day = Math.max(1, Math.min(28, Math.trunc(day)));
  try {
    await saveSetting('batas_bayar_tgl', String(day));
    return ok(`Tanggal jatuh tempo default disimpan: setiap tanggal ${day}.`);
  } catch (e: any) {
    return serverError('[inv_mass_default_due]', e, 'Gagal menyimpan tanggal batas bayar.');
  }
}
