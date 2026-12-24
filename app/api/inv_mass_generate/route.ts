import { NextRequest } from 'next/server';
import { getSetting, queryAll, queryExec, queryOne } from '@/lib/server/db';
import { enqueueWa, renderWa, waTemplate } from '@/lib/server/wa';
import { fail, ok, requireCap } from '@/lib/server/auth';
import { nowJakarta, todayJakarta } from '@/lib/server/time';
import { isRupiahInteger, isValidDateString, isValidPeriode } from '@/lib/server/validate';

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
  // Periode YYYY-MM dengan bulan 01-12 (2026-99 ditolak) dan jatuh tempo
  // tanggal kalender nyata (2026-02-31 ditolak lewat round-trip, bukan
  // sekadar Date.parse yang menggesernya ke Maret).
  if (!isValidPeriode(periode)) {
    return fail('Periode tidak valid (format YYYY-MM, bulan 01-12).', 400);
  }
  if (!isValidDateString(batas)) {
    return fail('Jatuh tempo tidak valid (tanggal kalender nyata, format YYYY-MM-DD).', 400);
  }
  const wantWA = b.wa === true || b.wa === 1 || b.wa === '1';
  const statuses = scope === 'semua' ? ['aktif','isolir'] : [scope];
  const customerId = Number(b.customer_id || 0);
  const qs = statuses.map(() => '?').join(',');
  const filters = [`c.status IN (${qs})`, 'NOT EXISTS (SELECT 1 FROM invoices i WHERE i.customer_id=c.id AND i.periode_bulan=?)'];
  const args: any[] = [...statuses];
  if (customerId > 0) { filters.splice(1, 0, 'c.id=?'); args.push(customerId); }
  args.push(periode);
  // LEFT JOIN: pelanggan tanpa paket (atau paketnya sudah terhapus) tidak
  // hilang diam-diam — dilaporkan sebagai dilewati di respons.
  const customers = await queryAll(`SELECT c.id,c.nama_pelanggan,c.whatsapp,c.package_id,p.harga FROM customers c LEFT JOIN packages p ON p.id=c.package_id WHERE ${filters.join(' AND ')} ORDER BY c.nama_pelanggan`, args);
  let created = 0, waQueued = 0, waSkip = 0, waFailed = 0;
  const skippedNoPackage: string[] = [];
  const skippedBadPrice: string[] = [];
  const waEnabled = (await getSetting('wa_enabled','0')) === '1';
  for (const c of customers) {
    if (!c.package_id || c.harga === null || c.harga === undefined) {
      skippedNoPackage.push(String(c.nama_pelanggan || `#${c.id}`));
      continue;
    }
    // Nominal rupiah integer >= 0 di jalur tulis (kolom REAL lama tidak
    // dimigrasi; harga paket pecahan/negatif tidak diterbitkan jadi tagihan).
    if (!isRupiahInteger(c.harga)) {
      skippedBadPrice.push(String(c.nama_pelanggan || `#${c.id}`));
      continue;
    }
    const base = `INV-${periode.replace('-','')}-${c.id}`;
    let inserted = false, invoiceNo = '', invoiceId = 0;
    for (let suffix = 1; suffix <= 99; suffix++) {
      invoiceNo = suffix === 1 ? base : `${base}-${suffix}`;
      const res = await queryExec("INSERT INTO invoices (nomor_tagihan,customer_id,periode_bulan,total_tagihan,tanggal_dibuat,batas_bayar,status) VALUES (?,?,?,?,?,?,'unpaid') ON CONFLICT DO NOTHING", [invoiceNo,c.id,periode,Number(c.harga || 0),nowJakarta(),`${batas} 23:59:59`]);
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
    try {
      const queued = await enqueueWa({
        customerId: c.id, invoiceId: invoiceId || null, tipe: 'tagihan',
        target: phone, pesan: message,
        dedupKey: invoiceId ? `tagihan:${invoiceId}:${todayJakarta()}` : null,
      });
      if (queued) waQueued++; else waSkip++;
    } catch { waFailed++; }
  }
  let waInfo = '';
  if (wantWA) waInfo = `, WA diantrekan: ${waQueued} (lewati ${waSkip})${waFailed ? `, gagal diantrekan: ${waFailed}` : ''}` + (waEnabled ? '' : ' — gateway WA nonaktif, pesan terkirim setelah WA diaktifkan');
  else waInfo = ', WA tidak diantrekan';
  const skipped = skippedNoPackage.length + skippedBadPrice.length;
  let skipInfo = '';
  if (skippedNoPackage.length) {
    const names = skippedNoPackage.slice(0, 10).join(', ');
    skipInfo += ` Dilewati ${skippedNoPackage.length} pelanggan tanpa paket: ${names}${skippedNoPackage.length > 10 ? ', …' : ''}.`;
  }
  if (skippedBadPrice.length) {
    const names = skippedBadPrice.slice(0, 10).join(', ');
    skipInfo += ` Dilewati ${skippedBadPrice.length} pelanggan dengan harga paket tidak valid (harus rupiah integer >= 0): ${names}${skippedBadPrice.length > 10 ? ', …' : ''}.`;
  }
  const label = (customerId > 0 ? `Tagihan pelanggan periode ${periode}: ${created} tagihan dibuat${waInfo}.` : `Tagihan massal periode ${periode}: ${created} tagihan dibuat${waInfo}.`) + skipInfo;
  return ok(label, {
    created, wa_queued:waQueued, wa_skip:waSkip, wa_failed:waFailed,
    skipped, skipped_no_package:skippedNoPackage.length,
    skipped_no_package_names:skippedNoPackage.slice(0, 50),
    skipped_bad_price:skippedBadPrice.length,
    skipped_bad_price_names:skippedBadPrice.slice(0, 50),
  });
}
