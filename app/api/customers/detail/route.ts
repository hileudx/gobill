import { NextRequest } from 'next/server';
import { queryAll, queryOne } from '@/lib/server/db';
import { fail, hasCapability, json, requireCap } from '@/lib/server/auth';
import { empty, toInt } from '@/lib/server/helpers';

export async function GET(req: NextRequest) {
  const me = await requireCap(req, 'customers.view');
  if (me instanceof Response) return me;
  const id = toInt(new URL(req.url).searchParams.get('id'));
  const c = await queryOne(
    "SELECT c.*, p.nama_paket as package_name, p.harga as package_price, p.profile_mikrotik as package_profile, r.lokasi_site as router_name, r.ip_address as router_ip FROM customers c LEFT JOIN packages p ON p.id=c.package_id LEFT JOIN routers r ON r.id=c.router_id WHERE c.id=?",
    [id]
  );
  if (!c) return fail('Pelanggan tidak ditemukan.', 404);
  let invoices: any[] = [];
  if (hasCapability(me as any, 'invoices.view')) {
    invoices = await queryAll(
      "SELECT i.*, py.tanggal_bayar, u.name AS admin_name FROM invoices i LEFT JOIN payments py ON py.id=(SELECT MAX(p2.id) FROM payments p2 WHERE p2.invoice_id=i.id) LEFT JOIN users u ON u.id=py.diproses_oleh WHERE i.customer_id=? ORDER BY i.batas_bayar DESC, i.id DESC",
      [id]
    );
  }
  // Router cukup id + label lokasi (fallback server bila kosong, bukan
  // IP); IP router pelanggan hanya untuk pemegang routers.view.
  const routerRows = await queryAll('SELECT id,lokasi_site FROM routers ORDER BY lokasi_site ASC, id DESC');
  const routers = routerRows.map((r: any) => ({ id: r.id, lokasi_site: String(r.lokasi_site || '').trim() || `Router #${r.id}` }));
  if (c.router_id && !String(c.router_name || '').trim()) c.router_name = `Router #${c.router_id}`;
  if (!hasCapability(me as any, 'routers.view')) c.router_ip = null;
  const packages = await queryAll("SELECT * FROM packages WHERE COALESCE(tipe,'pppoe') <> 'hotspot' ORDER BY nama_paket ASC");
  return json({ success: true, customer: c, invoices: empty(invoices), routers: empty(routers), packages: empty(packages) });
}
