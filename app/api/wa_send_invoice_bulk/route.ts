import { NextRequest } from 'next/server';
import { getSetting, queryAll } from '@/lib/server/db';
import { fail, json, requireCap } from '@/lib/server/auth';
import { normalizeWaPhone, queueInvoiceWhatsApp } from '@/lib/server/wa';

// Bulk Kirim WA tagihan dari tabel Tagihan.
// - Capability wa.send (sama dengan kirim per tagihan).
// - Maks 100 tagihan per permintaan; ID didedupe di server.
// - Pesan DIANTREKAN ke wa_queue (bukan kirim sinkron beruntun), termasuk
//   saat gateway WA nonaktif — terkirim setelah WA diaktifkan.
// - Yang sudah lunas / tanpa nomor / nomor duplikat dalam satu permintaan /
//   sudah antre dilewati dan dilaporkan per tagihan.
const MAX_BULK = 100;

export async function POST(req: NextRequest) {
  const me = await requireCap(req, 'wa.send');
  if (me instanceof Response) return me;
  const b = await req.json().catch(() => ({} as any));
  if (!Array.isArray(b.invoice_ids)) return fail('Daftar tagihan (invoice_ids) wajib berupa array.', 400);
  const ids: number[] = [];
  const seen = new Set<number>();
  for (const raw of b.invoice_ids) {
    const id = Number(raw);
    if (!Number.isInteger(id) || id <= 0) return fail('ID tagihan tidak valid.', 400);
    if (!seen.has(id)) { seen.add(id); ids.push(id); }
  }
  if (ids.length === 0) return fail('Pilih minimal satu tagihan.', 400);
  if (ids.length > MAX_BULK) return fail(`Maksimal ${MAX_BULK} tagihan per permintaan bulk WA.`, 400);

  const ph = ids.map(() => '?').join(',');
  const rows = await queryAll(
    `SELECT i.id, i.customer_id, i.nomor_tagihan, i.periode_bulan, i.total_tagihan, i.batas_bayar, i.status, c.nama_pelanggan, c.whatsapp
     FROM invoices i JOIN customers c ON c.id=i.customer_id WHERE i.id IN (${ph})`,
    ids
  );
  const byId = new Map(rows.map(r => [Number(r.id), r]));

  const details: any[] = [];
  const phonesUsed = new Set<string>();
  let queued = 0, skipped = 0, failed = 0;
  for (const id of ids) {
    const inv = byId.get(id);
    if (!inv) { skipped++; details.push({ invoice_id: id, status: 'lewat', alasan: 'tagihan tidak ditemukan' }); continue; }
    const base = { invoice_id: id, nomor_tagihan: inv.nomor_tagihan, nama: inv.nama_pelanggan };
    if (['paid', 'lunas'].includes(String(inv.status))) {
      skipped++; details.push({ ...base, status: 'lewat', alasan: 'sudah lunas' }); continue;
    }
    const phone = normalizeWaPhone(String(inv.whatsapp || ''));
    if (phone && phonesUsed.has(phone)) {
      skipped++; details.push({ ...base, status: 'lewat', alasan: 'nomor WA duplikat dalam permintaan ini' }); continue;
    }
    const out = await queueInvoiceWhatsApp(inv);
    if (out.status === 'antre') { queued++; if (out.phone) phonesUsed.add(out.phone); }
    else if (out.status === 'gagal') failed++;
    else skipped++;
    details.push({ ...base, status: out.status, ...(out.alasan ? { alasan: out.alasan } : {}) });
  }

  const waOn = (await getSetting('wa_enabled', '0')) === '1';
  let message = `Bulk WA tagihan: ${queued} diantrekan, ${skipped} dilewati${failed ? `, ${failed} gagal` : ''}.`;
  if (queued && !waOn) message += ' Gateway WA nonaktif — pesan terkirim setelah WA diaktifkan.';
  return json({ success: true, message, queued, skipped, failed, waOn, details });
}
