import { NextRequest } from 'next/server';
import { getSetting, queryOne, txExecResult } from '@/lib/server/db';
import { fail, ok, requireCap } from '@/lib/server/auth';
import { routerOS, rosTrap } from '@/lib/server/routeros';
import { sendInvoiceWhatsApp } from '@/lib/server/wa';

export async function POST(req: NextRequest) {
  const me = await requireCap(req, 'invoices.pay');
  if (me instanceof Response) return me;
  const b = await req.json().catch(() => ({} as any));
  const id = Number(b.invoice_id || 0);
  if (!id) return fail('invoice_id tidak valid', 400);
  const invoice = await queryOne('SELECT i.*,c.nama_pelanggan,c.whatsapp,c.pppoe_username,c.router_id,c.package_id FROM invoices i JOIN customers c ON c.id=i.customer_id WHERE i.id=?', [id]);
  if (!invoice) return fail('Tagihan tidak ditemukan', 404);
  const method = String(b.metode || '').trim().toLowerCase();
  if (!['tunai','transfer','qris','lainnya'].includes(method)) return fail('Metode pembayaran wajib dipilih (tunai/transfer/qris/lainnya).', 400);
  if (['paid','lunas'].includes(String(invoice.status))) return ok('Tagihan sudah lunas');
  const other = await queryOne("SELECT COUNT(*) as c FROM invoices WHERE customer_id=? AND id<>? AND status NOT IN ('paid','lunas')", [invoice.customer_id,id]);
  const otherUnpaid = Number(other?.c || 0);
  const stmts: any[][] = [
    ["UPDATE invoices SET status='paid',tanggal_lunas=datetime('now','localtime') WHERE id=? AND status NOT IN ('paid','lunas')",id],
    ["INSERT INTO payments (invoice_id,nominal_bayar,tanggal_bayar,diproses_oleh,keterangan,metode) VALUES (?,?,datetime('now','localtime'),?,'Pelunasan via admin',?)",id,Number(invoice.total_tagihan || 0),(me as any).id,method],
  ];
  if (otherUnpaid === 0) stmts.push(['UPDATE customers SET status=? WHERE id=?','aktif',invoice.customer_id]);
  try {
    const changes = await txExecResult(stmts);
    if (changes[0] === 0) return ok('Tagihan sudah lunas');
  } catch (e: any) { return fail(`Gagal update DB: ${e?.message || e}`, 500); }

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
  let waMsg = '';
  if ((await getSetting('wa_enabled','0')) === '1') {
    const sent = await sendInvoiceWhatsApp(invoice,String((me as any).name || ''),true);
    if (sent.message !== 'Nomor WA pelanggan kosong/tidak valid.') waMsg = sent.ok ? ` ${sent.message}` : ` WA gagal: ${sent.message}`;
  }
  const arrears = otherUnpaid > 0 ? ` Pelanggan tetap isolir: masih ada ${otherUnpaid} tagihan nunggak lain.` : '';
  return ok(`Tagihan dilunasi.${microMsg}${waMsg}${arrears}`, { invoice_id:id });
}
