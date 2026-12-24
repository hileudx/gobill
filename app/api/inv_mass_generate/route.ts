import { NextRequest } from 'next/server';
import { getSetting, queryAll, queryExec, queryOne } from '@/lib/server/db';
import { enqueueWa, renderWa, waTemplate } from '@/lib/server/wa';
import { fail, ok, requireCap } from '@/lib/server/auth';

function phoneNormalize(value: string) {
  let digits = value.replace(/\D/g, '');
  if (digits.startsWith('0')) digits = '62' + digits.slice(1);
  return digits;
}
function rupiah(value: any) { return new Intl.NumberFormat('id-ID').format(Number(value || 0)); }

export async function POST(req: NextRequest) {
  const u = await requireCap(req, 'invoices.mass');
  if (u instanceof Response) return u;
  const b = await req.json().catch(() => ({} as any));
  const periode = String(b.periode || '').trim();
  const batas = String(b.batas_bayar || '').trim();
  let scope = String(b.scope || 'aktif');
  if (!['aktif','isolir','semua'].includes(scope)) scope = 'aktif';
  if (!/^\d{4}-\d{2}$/.test(periode)) return fail('Periode tidak valid.', 400);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(batas) || Number.isNaN(Date.parse(`${batas}T00:00:00`))) return fail('Jatuh tempo tidak valid.', 400);
  const wantWA = b.wa === true || b.wa === 1 || b.wa === '1';
  const statuses = scope === 'semua' ? ['aktif','isolir'] : [scope];
  const customerId = Number(b.customer_id || 0);
  const qs = statuses.map(() => '?').join(',');
  const filters = [`c.status IN (${qs})`, 'NOT EXISTS (SELECT 1 FROM invoices i WHERE i.customer_id=c.id AND i.periode_bulan=?)'];
  const args: any[] = [...statuses];
  if (customerId > 0) { filters.splice(1, 0, 'c.id=?'); args.push(customerId); }
  args.push(periode);
  const customers = await queryAll(`SELECT c.id,c.nama_pelanggan,c.whatsapp,p.harga FROM customers c JOIN packages p ON p.id=c.package_id WHERE ${filters.join(' AND ')} ORDER BY c.nama_pelanggan`, args);
  let created = 0, waQueued = 0, waSkip = 0, waFailed = 0;
  const waEnabled = (await getSetting('wa_enabled','0')) === '1';
  for (const c of customers) {
    const base = `INV-${periode.replace('-','')}-${c.id}`;
    let inserted = false, invoiceNo = '', invoiceId = 0;
    for (let suffix = 1; suffix <= 99; suffix++) {
      invoiceNo = suffix === 1 ? base : `${base}-${suffix}`;
      const res = await queryExec("INSERT INTO invoices (nomor_tagihan,customer_id,periode_bulan,total_tagihan,tanggal_dibuat,batas_bayar,status) VALUES (?,?,?, ?,datetime('now','localtime'),?,'unpaid') ON CONFLICT DO NOTHING", [invoiceNo,c.id,periode,Number(c.harga || 0),`${batas} 23:59:59`]);
      if (res.changes > 0) { inserted = true; invoiceId = res.lastInsertId; break; }
      const dup = await queryOne('SELECT id FROM invoices WHERE customer_id=? AND periode_bulan=?', [c.id,periode]);
      if (dup) break;
    }
    if (!inserted) continue;
    created++;
    if (!wantWA) continue;
    const phone = phoneNormalize(String(c.whatsapp || ''));
    // Gateway WA nonaktif TIDAK membatalkan antrean: pesan tetap masuk
    // wa_queue dan terkirim setelah WA diaktifkan.
    if (!phone) { waSkip++; continue; }
    // Renderer bersama ({{nama}} dan {nama} sama), template kosong -> default,
    // dedup_key unik per tagihan per hari + invoice_id untuk validasi ulang
    // sebelum kirim (T7).
    const tpl = await waTemplate('wa_tpl_tagihan');
    const message = await renderWa(tpl, { nama:String(c.nama_pelanggan || ''), periode, nominal:'Rp ' + rupiah(c.harga), nomor:invoiceNo, jatuh_tempo:batas });
    const todayJakarta = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Jakarta' }).format(new Date());
    try {
      const queued = await enqueueWa({
        customerId: c.id, invoiceId: invoiceId || null, tipe: 'tagihan',
        target: phone, pesan: message,
        dedupKey: invoiceId ? `tagihan:${invoiceId}:${todayJakarta}` : null,
      });
      if (queued) waQueued++; else waSkip++;
    } catch { waFailed++; }
  }
  let waInfo = '';
  if (wantWA) waInfo = `, WA diantrekan: ${waQueued} (lewati ${waSkip})${waFailed ? `, gagal diantrekan: ${waFailed}` : ''}` + (waEnabled ? '' : ' — gateway WA nonaktif, pesan terkirim setelah WA diaktifkan');
  else waInfo = ', WA tidak diantrekan';
  const label = customerId > 0 ? `Tagihan pelanggan periode ${periode}: ${created} tagihan dibuat${waInfo}.` : `Tagihan massal periode ${periode}: ${created} tagihan dibuat${waInfo}.`;
  return ok(label, { created, wa_queued:waQueued, wa_skip:waSkip, wa_failed:waFailed });
}
