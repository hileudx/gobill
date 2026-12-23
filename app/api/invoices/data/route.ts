import { NextRequest } from 'next/server';
import { queryAll, queryOne } from '@/lib/server/db';
import { json, requireCap } from '@/lib/server/auth';
import { escapeLike } from '@/lib/server/helpers';

function todayJakarta() {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Jakarta' }).format(new Date());
}
function addDays(dateStr: string, days: number) {
  const d = new Date(dateStr + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export async function GET(req: NextRequest) {
  const u = await requireCap(req, 'invoices.view');
  if (u instanceof Response) return u;
  const sp = new URL(req.url).searchParams;
  const filter = sp.get('filter') || '';
  const q = (sp.get('q') || '').trim();
  const periode = sp.get('periode') || '';
  const today = todayJakarta();

  // Perbandingan rentang string tanggal: berlaku untuk kolom TEXT
  // (SQLite/Turso) maupun date/timestamp (Postgres), tanpa date()/substr().
  const where: string[] = [];
  const params: any[] = [];
  if (filter === 'berjalan') { where.push("i.status NOT IN ('paid','lunas') AND i.batas_bayar >= ?"); params.push(today); }
  else if (filter === 'nunggak') { where.push("i.status NOT IN ('paid','lunas') AND i.batas_bayar < ?"); params.push(today); }
  else if (filter === 'lunas') { where.push("i.status IN ('paid','lunas')"); }
  if (/^\d{4}-\d{2}$/.test(periode)) { where.push('i.periode_bulan = ?'); params.push(periode); }
  if (q) {
    const like = '%' + escapeLike(q) + '%';
    where.push("(c.nama_pelanggan ILIKE ? ESCAPE '\\' OR i.nomor_tagihan ILIKE ? ESCAPE '\\' OR c.whatsapp ILIKE ? ESCAPE '\\')");
    params.push(like, like, like);
  }
  const whereSql = where.length ? ' WHERE ' + where.join(' AND ') : '';
  const fromSql = ' FROM invoices i JOIN customers c ON c.id=i.customer_id';

  const perPage = 25;
  let page = Math.max(1, Math.trunc(Number(sp.get('page') || 1)) || 1);
  const count = await queryOne('SELECT COUNT(*) as c' + fromSql + whereSql, params);
  const total = Number(count?.c || 0);
  page = Math.min(page, Math.max(1, Math.ceil(total / perPage)));

  const orderSql = filter === 'berjalan' || filter === 'nunggak'
    ? ' ORDER BY i.batas_bayar ASC, i.id ASC'
    : ' ORDER BY i.batas_bayar DESC, i.id DESC';
  const rows = await queryAll(
    'SELECT i.id, i.customer_id, i.nomor_tagihan, i.periode_bulan, i.total_tagihan, i.batas_bayar, i.tanggal_lunas, i.status, c.nama_pelanggan AS cname, c.whatsapp, py.tanggal_bayar, py.metode, adm.name AS admin_name' +
      fromSql +
      ' LEFT JOIN payments py ON py.id=(SELECT MAX(p2.id) FROM payments p2 WHERE p2.invoice_id=i.id) LEFT JOIN users adm ON adm.id=py.diproses_oleh' +
      whereSql + orderSql + ' LIMIT ? OFFSET ?',
    [...params, perPage, (page - 1) * perPage]
  );

  const periodeRows = await queryAll('SELECT DISTINCT periode_bulan FROM invoices ORDER BY periode_bulan DESC LIMIT 24');
  const sum = await queryOne(
    `SELECT
       SUM(CASE WHEN status NOT IN ('paid','lunas') AND batas_bayar >= ? THEN 1 ELSE 0 END) AS berjalan_count,
       COALESCE(SUM(CASE WHEN status NOT IN ('paid','lunas') AND batas_bayar >= ? THEN total_tagihan ELSE 0 END),0) AS berjalan_total,
       SUM(CASE WHEN status NOT IN ('paid','lunas') AND batas_bayar >= ? AND batas_bayar < ? THEN 1 ELSE 0 END) AS jatuh_tempo_count,
       COALESCE(SUM(CASE WHEN status NOT IN ('paid','lunas') AND batas_bayar >= ? AND batas_bayar < ? THEN total_tagihan ELSE 0 END),0) AS jatuh_tempo_total,
       SUM(CASE WHEN status NOT IN ('paid','lunas') AND batas_bayar < ? THEN 1 ELSE 0 END) AS nunggak_count,
       COALESCE(SUM(CASE WHEN status NOT IN ('paid','lunas') AND batas_bayar < ? THEN total_tagihan ELSE 0 END),0) AS nunggak_total,
       COUNT(DISTINCT CASE WHEN status NOT IN ('paid','lunas') AND batas_bayar < ? THEN customer_id END) AS nunggak_pelanggan
     FROM invoices`,
    [today, today, today, addDays(today, 8), today, addDays(today, 8), today, today, today]
  );
  const paidToday = await queryOne(
    'SELECT COALESCE(SUM(nominal_bayar),0) as total FROM payments WHERE tanggal_bayar >= ? AND tanggal_bayar < ?',
    [today, addDays(today, 1)]
  );
  const lunasHariIni = Number(paidToday?.total || 0);

  return json({
    success: true,
    rows,
    total,
    page,
    perPage,
    periodes: periodeRows.map(r => String(r.periode_bulan)),
    totalHariIni: lunasHariIni,
    summary: {
      berjalanCount: Number(sum?.berjalan_count || 0),
      berjalanTotal: Number(sum?.berjalan_total || 0),
      jatuhTempoCount: Number(sum?.jatuh_tempo_count || 0),
      jatuhTempoTotal: Number(sum?.jatuh_tempo_total || 0),
      nunggakCount: Number(sum?.nunggak_count || 0),
      nunggakTotal: Number(sum?.nunggak_total || 0),
      nunggakPelanggan: Number(sum?.nunggak_pelanggan || 0),
      lunasHariIni,
    },
  });
}
