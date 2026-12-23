import { NextRequest } from 'next/server';
import { getSetting, isPg, queryOne, txRun } from '@/lib/server/db';
import { fail, ok, requireCap } from '@/lib/server/auth';
import { routerOS, rosTrap } from '@/lib/server/routeros';
import { sendInvoiceWhatsApp } from '@/lib/server/wa';

export async function POST(req: NextRequest) {
  const me = await requireCap(req, 'invoices.pay');
  if (me instanceof Response) return me;
  const b = await req.json().catch(() => ({} as any));
  const id = Number(b.invoice_id || 0);
  if (!id) return fail('invoice_id tidak valid', 400);
  // Baca awal hanya untuk urutan error API (404 sebelum 400 metode). Status,
  // nominal, dan tunggakan yang dipakai untuk keputusan TIDAK diambil dari
  // snapshot ini — semuanya dibaca ulang di dalam transaksi di bawah, supaya
  // pembayaran konkuren/double-click tidak mencatat payments ganda.
  const existing = await queryOne('SELECT i.id FROM invoices i JOIN customers c ON c.id=i.customer_id WHERE i.id=?', [id]);
  if (!existing) return fail('Tagihan tidak ditemukan', 404);
  const method = String(b.metode || '').trim().toLowerCase();
  if (!['tunai','transfer','qris','lainnya'].includes(method)) return fail('Metode pembayaran wajib dipilih (tunai/transfer/qris/lainnya).', 400);

  // Satu transaksi interaktif: cek status -> tandai lunas -> insert payment
  // -> hitung ulang tunggakan lain -> aktifkan pelanggan bila bersih.
  // Insert payment hanya terjadi bila transaksi ini yang mengubah tagihan
  // dari belum lunas menjadi lunas:
  // - Postgres: SELECT ... FOR UPDATE mengunci baris tagihan; transaksi
  //   konkuren menunggu, lalu membaca status terbaru ('paid') dan berhenti
  //   tanpa insert.
  // - SQLite/Turso: txRun memakai transaction('write') (BEGIN IMMEDIATE),
  //   jadi penulis lain tidak bisa menyela antara cek dan insert; yang
  //   kalah bisa kena busy/locked dan di-retry di bawah, lalu melihat
  //   status 'paid' dan berhenti tanpa insert.
  // UPDATE kondisional + cek changes adalah pagar kedua, dan index unik
  // uq_payments_invoice (lib/server/db.ts) pagar terakhirnya.
  let result: any;
  for (let attempt = 1; ; attempt++) {
    try {
      result = await txRun(async (tx) => {
        const lock = isPg() ? ' FOR UPDATE OF i' : '';
        const inv = await tx.queryOne(`SELECT i.*,c.nama_pelanggan,c.whatsapp,c.pppoe_username,c.router_id,c.package_id FROM invoices i JOIN customers c ON c.id=i.customer_id WHERE i.id=?${lock}`, [id]);
        if (!inv) return { notFound: true };
        if (['paid','lunas'].includes(String(inv.status))) return { alreadyPaid: true };
        const upd = await tx.exec("UPDATE invoices SET status='paid',tanggal_lunas=datetime('now','localtime') WHERE id=? AND status NOT IN ('paid','lunas')", [id]);
        if (upd.changes === 0) return { alreadyPaid: true };
        await tx.exec("INSERT INTO payments (invoice_id,nominal_bayar,tanggal_bayar,diproses_oleh,keterangan,metode) VALUES (?,?,datetime('now','localtime'),?,'Pelunasan via admin',?)", [id, Number(inv.total_tagihan || 0), (me as any).id, method]);
        const other = await tx.queryOne("SELECT COUNT(*) as c FROM invoices WHERE customer_id=? AND id<>? AND status NOT IN ('paid','lunas')", [inv.customer_id, id]);
        const otherUnpaid = Number(other?.c || 0);
        if (otherUnpaid === 0) await tx.exec('UPDATE customers SET status=? WHERE id=?', ['aktif', inv.customer_id]);
        return { invoice: inv, otherUnpaid };
      });
      break;
    } catch (e: any) {
      const msg = String(e?.message || e);
      // Kalah race di SQLite/Turso (busy/locked) atau deadlock/serialisasi
      // di Postgres: seluruh transaksi sudah ter-rollback, jadi aman
      // diulang dari awal — percobaan berikutnya akan melihat status
      // terbaru. Efek samping di luar DB (MikroTik/WA) belum terjadi.
      const retryable = /busy|locked|deadlock|serialization/i.test(msg) || ['40P01','40001'].includes(String(e?.code || ''));
      if (retryable && attempt < 5) { await new Promise(r => setTimeout(r, 50 * attempt)); continue; }
      // Pagar terakhir index unik payments(invoice_id) yang menolak insert
      // (mis. payment sudah tercatat tapi status belum terbaca lunas saat
      // cek): bila tagihan ternyata sudah lunas, ini bukan error.
      if (/unique|duplicate/i.test(msg)) {
        const cur = await queryOne('SELECT status FROM invoices WHERE id=?', [id]).catch(() => null);
        if (cur && ['paid','lunas'].includes(String(cur.status))) return ok('Tagihan sudah lunas');
      }
      return fail(`Gagal update DB: ${msg}`, 500);
    }
  }
  if (result.notFound) return fail('Tagihan tidak ditemukan', 404);
  if (result.alreadyPaid) return ok('Tagihan sudah lunas');
  const invoice = result.invoice;
  const otherUnpaid = result.otherUnpaid;

  let microMsg = '';
  if (otherUnpaid === 0 && invoice.router_id && invoice.pppoe_username) {
    const router = await queryOne('SELECT * FROM routers WHERE id=?', [invoice.router_id]);
    if (router) {
      const client = routerOS(router, 5000);
      if (await client.connect()) {
        try {
          const result = await client.comm('/ppp/secret/print', { '?name':String(invoice.pppoe_username) }, ['?name']);
          const secret = result.find(r => r.name === invoice.pppoe_username);
          if (secret?.['.id']) {
            const pkg = await queryOne('SELECT profile_mikrotik FROM packages WHERE id=?', [invoice.package_id]);
            const args = ['/ppp/secret/set', `=.id=${secret['.id']}`, '=disabled=no'];
            if (pkg?.profile_mikrotik) args.push(`=profile=${pkg.profile_mikrotik}`);
            const out = await client.talk(args);
            const error = rosTrap(out);
            microMsg = error ? ` (gagal aktifkan PPPoE: ${error})` : ' PPPoE diaktifkan kembali di MikroTik.';
          } else microMsg = ' (secret PPPoE tidak ditemukan di MikroTik)';
        } catch (e: any) { microMsg = ` (gagal aktifkan PPPoE: ${e?.message || e})`; }
        finally { client.disconnect(); }
      } else microMsg = ` (gagal aktifkan PPPoE di MikroTik ${router.ip_address})`;
    }
  }
  // Kwitansi WA: jalur yang sama seperti sebelumnya (sendInvoiceWhatsApp,
  // forcePaid=true), kini dikendalikan checkbox dialog Lunasi lewat
  // kirim_kwitansi_wa. Field tidak dikirim (klien lama) = perilaku lama
  // (kirim otomatis). Pembayaran di atas sudah tercatat; kegagalan WA
  // (gateway nonaktif, nomor kosong, gateway error) TIDAK menggagalkan
  // pembayaran — dilaporkan lewat kwitansi_wa='gagal' + pesan, supaya UI
  // bisa menampilkan toast peringatan yang jelas.
  const kirimKwitansi = b.kirim_kwitansi_wa === undefined ? true : !!b.kirim_kwitansi_wa;
  let waMsg = '';
  let kwitansiWa = 'tidak_diminta';
  let kwitansiWaPesan = '';
  if (kirimKwitansi) {
    try {
      if ((await getSetting('wa_enabled','0')) !== '1') {
        kwitansiWa = 'gagal';
        kwitansiWaPesan = 'gateway WhatsApp nonaktif';
      } else {
        const sent = await sendInvoiceWhatsApp(invoice,String((me as any).name || ''),true);
        kwitansiWa = sent.ok ? 'terkirim' : 'gagal';
        kwitansiWaPesan = sent.message;
      }
    } catch (e: any) {
      kwitansiWa = 'gagal';
      kwitansiWaPesan = e?.message || 'gagal menghubungi gateway WA';
    }
    waMsg = kwitansiWa === 'terkirim' ? ` ${kwitansiWaPesan}` : ` Kwitansi WA gagal terkirim: ${kwitansiWaPesan}`;
  }
  const arrears = otherUnpaid > 0 ? ` Pelanggan tetap isolir: masih ada ${otherUnpaid} tagihan nunggak lain.` : '';
  return ok(`Tagihan dilunasi.${microMsg}${waMsg}${arrears}`, { invoice_id:id, kwitansi_wa:kwitansiWa, kwitansi_wa_pesan:kwitansiWaPesan });
}
