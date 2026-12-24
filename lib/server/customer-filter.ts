import { escapeLike } from './helpers';

// Filter daftar pelanggan yang dipakai bersama halaman Pelanggan
// (GET /api/customers) dan ekspor CSV (/api/customers/export), supaya
// hasil ekspor selalu sama dengan kategori/filter/pencarian aktif.
export function customerFilter(sp: URLSearchParams) {
  const status = sp.get('status') || '';
  const koneksi = sp.get('koneksi') || '';
  const kata = (sp.get('q') || '').trim();
  const where: string[] = [];
  const params: any[] = [];
  if (status === 'aktif' || status === 'isolir') { where.push('c.status = ?'); params.push(status); }
  if (koneksi === 'online' || koneksi === 'offline') { where.push('c.status_koneksi = ?'); params.push(koneksi); }
  if (kata) {
    const like = '%' + escapeLike(kata) + '%';
    where.push("(c.nama_pelanggan ILIKE ? ESCAPE '\\' OR c.pppoe_username ILIKE ? ESCAPE '\\' OR c.whatsapp ILIKE ? ESCAPE '\\' OR c.alamat ILIKE ? ESCAPE '\\')");
    params.push(like, like, like, like);
  }
  return { status, koneksi, kata, whereSql: where.length ? ' WHERE ' + where.join(' AND ') : '', params };
}
