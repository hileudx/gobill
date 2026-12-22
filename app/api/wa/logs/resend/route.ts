import { NextRequest } from 'next/server';
import { queryOne } from '@/lib/server/db';
import { json, fail, requireCap } from '@/lib/server/auth';
import { sendWa } from '@/lib/server/wa';
export async function POST(req: NextRequest) {
  const u = await requireCap(req,'wa.resend'); if (u instanceof Response) return u;
  const b = await req.json().catch(()=>({} as any));
  const row = await queryOne('SELECT * FROM wa_logs WHERE id=?',[Number(b.id || 0)]);
  if (!row) return fail('Log WA tidak ditemukan.',404);
  if (String(row.status) !== 'gagal') return fail('Hanya pesan gagal yang dapat dikirim ulang.',400);
  const result = await sendWa(Number(row.customer_id || 0),String(row.tipe || ''),String(row.target || ''),String(row.pesan || ''));
  return json({success:result.ok,message:result.ok?'Pesan berhasil dikirim ulang.':`Gagal kirim ulang: ${result.message}`});
}
