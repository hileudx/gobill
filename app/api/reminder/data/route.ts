import { NextRequest } from 'next/server';
import { getSetting, queryAll, queryOne } from '@/lib/server/db';
import { json, requireCap } from '@/lib/server/auth';

function todayJakarta() {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Jakarta' }).format(new Date());
}
function addDays(dateStr: string, days: number) {
  const d = new Date(dateStr + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export async function GET(req: NextRequest) {
  const u = await requireCap(req, 'wa.send');
  if (u instanceof Response) return u;
  const sp = new URL(req.url).searchParams;
  const hariRaw = sp.get('hari');
  const hari = hariRaw === null || hariRaw === '' ? 1 : Math.max(0, Math.min(60, Math.trunc(Number(hariRaw)) || 0));
  let periode = sp.get('periode') || '';
  if (!/^\d{4}-\d{2}$/.test(periode)) periode = '';
  const hariTanggal = addDays(todayJakarta(), hari);

  const where = ["i.status NOT IN ('paid','lunas')", 'i.batas_bayar >= ?', 'i.batas_bayar < ?'];
  const params: any[] = [hariTanggal, addDays(hariTanggal, 1)];
  if (periode) { where.push('i.periode_bulan = ?'); params.push(periode); }
  const rows = await queryAll(
    `SELECT i.id, i.customer_id, i.nomor_tagihan, i.periode_bulan, i.total_tagihan, i.batas_bayar, c.nama_pelanggan AS cname, c.whatsapp,
       CASE WHEN EXISTS (SELECT 1 FROM wa_queue wq WHERE wq.status='pending' AND wq.tipe='reminder' AND wq.customer_id=i.customer_id AND wq.pesan LIKE '%' || i.nomor_tagihan || '%') THEN 1 ELSE 0 END AS wa_pending
     FROM invoices i JOIN customers c ON c.id=i.customer_id
     WHERE ${where.join(' AND ')} ORDER BY c.nama_pelanggan ASC, i.id ASC`,
    params
  );
  // Bentuk {periode_bulan} mengikuti ReminderForm (berbeda dari /invoices).
  const periodes = await queryAll('SELECT DISTINCT periode_bulan FROM invoices ORDER BY periode_bulan DESC LIMIT 24');
  const reminderPending = await queryOne("SELECT COUNT(*) as c FROM wa_queue WHERE status='pending' AND tipe='reminder'");
  const waPending = await queryOne("SELECT COUNT(*) as c FROM wa_queue WHERE status='pending'");

  return json({
    success: true,
    rows,
    hari,
    hariTanggal,
    periode,
    periodes,
    waOn: (await getSetting('wa_enabled', '0')) === '1',
    reminderPending: Number(reminderPending?.c || 0),
    waPending: Number(waPending?.c || 0),
  });
}
