import { NextRequest } from 'next/server';
import { queryAll } from '@/lib/server/db';
import { requireCap } from '@/lib/server/auth';
import { invoiceFilter } from '@/lib/server/invoice-filter';
import { CSV_MAX_ROWS, csvDateSuffix, csvResponse } from '@/lib/server/csv';

// Ekspor CSV tagihan sesuai filter/kategori/pencarian aktif (parameter
// yang sama dengan /api/invoices/data), semua baris hasil filter — bukan
// hanya halaman aktif. Batas 10.000 baris; bila terpotong ada catatan di
// baris terakhir CSV. Kolom dipilih eksplisit: tanpa kredensial apa pun.
export async function GET(req: NextRequest) {
  const u = await requireCap(req, 'invoices.view');
  if (u instanceof Response) return u;
  const sp = new URL(req.url).searchParams;
  const { today, whereSql, params, orderSql } = invoiceFilter(sp);
  const fetched = await queryAll(
    'SELECT i.nomor_tagihan, i.periode_bulan, c.nama_pelanggan, c.whatsapp, i.batas_bayar, i.total_tagihan, i.status, i.tanggal_dibuat, py.tanggal_bayar, py.metode, adm.name AS admin_name' +
      ' FROM invoices i JOIN customers c ON c.id=i.customer_id' +
      ' LEFT JOIN payments py ON py.id=(SELECT MAX(p2.id) FROM payments p2 WHERE p2.invoice_id=i.id) LEFT JOIN users adm ON adm.id=py.diproses_oleh' +
      whereSql + orderSql + ' LIMIT ?',
    [...params, CSV_MAX_ROWS + 1]
  );
  const truncated = fetched.length > CSV_MAX_ROWS;
  const rows = fetched.slice(0, CSV_MAX_ROWS).map(r => {
    const paid = ['paid', 'lunas'].includes(String(r.status));
    const status = paid ? 'Lunas' : String(r.batas_bayar || '').slice(0, 10) < today ? 'Nunggak' : 'Belum Lunas';
    const metode = { tunai: 'Tunai', cash: 'Tunai', transfer: 'Transfer', qris: 'QRIS' }[String(r.metode || '').toLowerCase()] || (r.metode ? String(r.metode) : '');
    return [
      r.nomor_tagihan, r.periode_bulan, r.nama_pelanggan, r.whatsapp || '',
      String(r.batas_bayar || '').slice(0, 10), Number(r.total_tagihan || 0), status,
      String(r.tanggal_bayar || '').slice(0, 19), metode, r.admin_name || '',
      String(r.tanggal_dibuat || '').slice(0, 19),
    ];
  });
  return csvResponse(
    `tagihan-${csvDateSuffix()}.csv`,
    ['Nomor Tagihan', 'Periode', 'Nama Pelanggan', 'No. WhatsApp', 'Jatuh Tempo', 'Nominal (Rp)', 'Status', 'Tanggal Lunas', 'Metode Pembayaran', 'Diterima Oleh', 'Tanggal Dibuat'],
    rows,
    truncated
  );
}
