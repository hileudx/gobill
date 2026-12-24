import { NextRequest } from 'next/server';
import { queryAll } from '@/lib/server/db';
import { requireCap } from '@/lib/server/auth';
import { customerFilter } from '@/lib/server/customer-filter';
import { CSV_MAX_ROWS, csvDateSuffix, csvResponse } from '@/lib/server/csv';

// Ekspor CSV pelanggan sesuai kategori/filter/pencarian aktif (parameter
// yang sama dengan GET /api/customers), semua baris hasil filter — bukan
// hanya halaman aktif. Batas 10.000 baris + catatan bila terpotong.
// Kolom dipilih eksplisit: TANPA username/password PPPoE, IP router,
// token, hash, atau kredensial apa pun.
export async function GET(req: NextRequest) {
  const u = await requireCap(req, 'customers.view');
  if (u instanceof Response) return u;
  const sp = new URL(req.url).searchParams;
  const { whereSql, params } = customerFilter(sp);
  const fetched = await queryAll(
    'SELECT c.nama_pelanggan, c.alamat, c.whatsapp, p.nama_paket, p.harga, r.lokasi_site AS router_name, c.status, c.status_koneksi, c.created_at' +
      ' FROM customers c LEFT JOIN packages p ON p.id=c.package_id LEFT JOIN routers r ON r.id=c.router_id' +
      whereSql + ' ORDER BY c.id DESC LIMIT ?',
    [...params, CSV_MAX_ROWS + 1]
  );
  const truncated = fetched.length > CSV_MAX_ROWS;
  const rows = fetched.slice(0, CSV_MAX_ROWS).map(r => [
    r.nama_pelanggan, r.alamat || '', r.whatsapp || '', r.nama_paket || '',
    r.harga == null ? '' : Number(r.harga), r.router_name || '',
    r.status === 'isolir' ? 'Isolir' : 'Aktif',
    r.status_koneksi === 'online' ? 'Online' : 'Offline',
    String(r.created_at || '').slice(0, 19),
  ]);
  return csvResponse(
    `pelanggan-${csvDateSuffix()}.csv`,
    ['Nama Pelanggan', 'Alamat', 'No. WhatsApp', 'Paket', 'Harga Paket (Rp)', 'Router', 'Status', 'Koneksi', 'Terdaftar Sejak'],
    rows,
    truncated
  );
}
