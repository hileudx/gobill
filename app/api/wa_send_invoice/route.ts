// @ts-nocheck
import { NextResponse } from 'next/server';
import { initDb, q1, getSetting } from '@/lib/server/db';
import { rupiah, waNormalizePhone, waRender, waDefaultTpl } from '@/lib/server/helpers';
import { waSend } from '@/lib/server/services';
import { requireRole, isNextResponse } from '@/lib/server/auth';
export const runtime = 'nodejs'; export const dynamic = 'force-dynamic';
export async function POST(req: Request) {
  await initDb();
  const me = await requireRole('super_admin'); if (isNextResponse(me)) return me;
  const b = await req.json().catch(() => ({}));
  const id = Number(b.invoice_id||0);
  const inv = await q1(`SELECT i.*, c.nama_pelanggan, c.whatsapp, c.id as customer_id, py.tanggal_bayar, u.name AS admin_name FROM invoices i JOIN customers c ON c.id=i.customer_id LEFT JOIN payments py ON py.invoice_id=i.id LEFT JOIN users u ON u.id=py.diproses_oleh WHERE i.id=?`, id);
  if (!inv) return NextResponse.json({ success:false, message:'Tagihan tidak ditemukan' }, { status:404 });
  const target = waNormalizePhone(inv.whatsapp||'');
  if (!target) return NextResponse.json({ success:false, message:'Nomor WA pelanggan kosong/tidak valid.' });
  const paid = ['paid','lunas'].includes(inv.status);
  const data = { nama: inv.nama_pelanggan, periode: inv.periode_bulan||'-', nominal: rupiah(inv.total_tagihan), nomor: inv.nomor_tagihan, jatuh_tempo: inv.batas_bayar, tanggal_lunas: inv.tanggal_lunas||inv.tanggal_bayar||'-', admin: inv.admin_name||'-' };
  const tipe = paid ? 'kwitansi' : 'tagihan';
  const tpl = await getSetting(paid?'wa_tpl_kwitansi':'wa_tpl_tagihan','') || waDefaultTpl(paid?'wa_tpl_kwitansi':'wa_tpl_tagihan');
  const r = await waSend(target, await waRender(tpl, data), inv.customer_id, tipe);
  return NextResponse.json({ success: r.ok, message: r.ok ? `WA ${tipe} terkirim ke ${target}.` : ('Gagal kirim WA: '+r.message) });
}
