// @ts-nocheck
import { initDb, q, q1 } from '@/lib/server/db';
import { getCurrentUser } from '@/lib/server/session';
import { redirect, notFound } from 'next/navigation';
import { rupiah } from '@/lib/server/helpers';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import CustomerEditForm from './CustomerEditForm';
import CustomerDeleteButton from './CustomerDeleteButton';

export const metadata = { title: 'Detail Pelanggan' };
export const dynamic = 'force-dynamic';

function DetailRow({ label, children }: any) {
  return (
    <div className="flex flex-col gap-1 border-b py-2.5 last:border-b-0 sm:flex-row sm:items-center sm:justify-between">
      <span className="text-sm text-muted-foreground">{label}</span>
      <span className="text-sm font-medium text-right">{children}</span>
    </div>
  );
}

export default async function CustomerDetailPage({ params }: any) {
  await initDb();
  const user = await getCurrentUser();
  if (!user) redirect('/login');
  const { id } = await params;
  const cid = Number(id);
  if (!cid) notFound();
  const c = await q1(`SELECT c.*, p.nama_paket as package_name, p.harga as package_price, p.profile_mikrotik as package_profile, r.lokasi_site as router_name, r.ip_address as router_ip FROM customers c LEFT JOIN packages p ON p.id=c.package_id LEFT JOIN routers r ON r.id=c.router_id WHERE c.id=?`, cid);
  if (!c) notFound();
  const [invoices, routers, packages] = await Promise.all([
    q(`SELECT i.*, py.tanggal_bayar, u.name AS admin_name FROM invoices i LEFT JOIN payments py ON py.id=(SELECT MAX(p2.id) FROM payments p2 WHERE p2.invoice_id=i.id) LEFT JOIN users u ON u.id=py.diproses_oleh WHERE i.customer_id=? ORDER BY i.batas_bayar DESC, i.id DESC`, cid),
    q('SELECT * FROM routers ORDER BY lokasi_site ASC, id DESC'),
    q('SELECT * FROM packages ORDER BY nama_paket ASC'),
  ]);
  const totalTagihan = invoices.reduce((s: number, i: any) => s + Number(i.total_tagihan || 0), 0);
  const totalLunas = invoices.filter((i: any) => ['paid','lunas'].includes(i.status)).reduce((s: number, i: any) => s + Number(i.total_tagihan || 0), 0);

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Pelanggan</p>
        <h1 className="text-xl font-semibold sm:text-2xl">{c.nama_pelanggan}</h1>
        <p className="text-sm text-muted-foreground">{c.pppoe_username || '-'} — {c.status === 'isolir' ? 'Isolir' : 'Aktif'}</p>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader><CardTitle>Informasi Pelanggan</CardTitle><CardDescription>Data pelanggan, koneksi, dan foto rumah.</CardDescription></CardHeader>
          <CardContent>
            <div className="flex flex-col gap-6 sm:flex-row">
              <div className="shrink-0">
                {c.foto_rumah ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={c.foto_rumah} alt={'Foto rumah ' + c.nama_pelanggan} className="h-44 w-64 max-w-full rounded-lg border object-cover" />
                ) : (
                  <div className="flex h-44 w-64 max-w-full items-center justify-center rounded-lg border border-dashed text-sm text-muted-foreground">Belum ada foto rumah</div>
                )}
              </div>
              <div className="min-w-0 flex-1">
                <DetailRow label="Nama Pelanggan">{c.nama_pelanggan || '-'}</DetailRow>
                <DetailRow label="Alamat">{c.alamat || '-'}</DetailRow>
                <DetailRow label="WhatsApp">{c.whatsapp || '-'}</DetailRow>
                <DetailRow label="Username PPPoE"><span className="font-mono text-xs">{c.pppoe_username || '-'}</span></DetailRow>
                <DetailRow label="Status">{c.status === 'isolir' ? <Badge variant="destructive">Isolir</Badge> : <Badge>Aktif</Badge>}</DetailRow>
                <DetailRow label="Koneksi">{c.status_koneksi === 'online' ? <Badge variant="secondary">Online</Badge> : <Badge variant="outline">Offline</Badge>}{c.ip ? <span className="ml-2 text-xs text-muted-foreground">{c.ip}</span> : null}</DetailRow>
                <DetailRow label="Terakhir Terlihat">{c.last_seen || '-'}</DetailRow>
              </div>
            </div>
            <div className="mt-6">
              <DetailRow label="Router">{c.router_name || '-'}{c.router_ip ? <span className="text-xs text-muted-foreground"> ({c.router_ip})</span> : null}</DetailRow>
              <DetailRow label="Paket">{c.package_name || '-'}{c.package_price ? <span className="text-xs text-muted-foreground"> • {rupiah(c.package_price)}</span> : null}</DetailRow>
              <DetailRow label="Profil MikroTik">{c.package_profile || '-'}</DetailRow>
              <DetailRow label="Terdaftar">{c.created_at || '-'}</DetailRow>
            </div>
          </CardContent>
        </Card>

        <div className="flex flex-wrap items-center gap-2 sm:justify-end">
          <CustomerEditForm row={c} routers={routers} packages={packages} />
          <CustomerDeleteButton row={c} />
        </div>
      </div>

      <Card>
        <CardHeader><CardTitle>Riwayat Tagihan</CardTitle><CardDescription>Total tagihan {rupiah(totalTagihan)} • Lunas {rupiah(totalLunas)} • {invoices.length} tagihan</CardDescription></CardHeader>
        <CardContent>
          {invoices.length === 0 ? <p className="text-sm text-muted-foreground">Belum ada tagihan untuk pelanggan ini.</p> : (<><p className="mb-2 text-xs text-muted-foreground md:hidden">Geser tabel ke samping untuk kolom lain.</p>
            <div className="overflow-x-auto"><Table>
              <TableHeader><TableRow><TableHead>Nomor / Periode</TableHead><TableHead>Jatuh Tempo</TableHead><TableHead>Nominal</TableHead><TableHead>Status</TableHead><TableHead>Lunas</TableHead><TableHead>Oleh</TableHead></TableRow></TableHeader>
              <TableBody>{invoices.map((i: any) => { const paid = ['paid','lunas'].includes(i.status); return (
                <TableRow key={i.id}>
                  <TableCell><div className="font-mono text-xs">{i.nomor_tagihan}</div><div className="text-xs text-muted-foreground">{i.periode_bulan}</div></TableCell>
                  <TableCell>{i.batas_bayar || '-'}</TableCell>
                  <TableCell>{rupiah(i.total_tagihan)}</TableCell>
                  <TableCell>{paid ? <Badge>Lunas</Badge> : <Badge variant="destructive">Belum Lunas</Badge>}</TableCell>
                  <TableCell>{i.tanggal_bayar || i.tanggal_lunas || '-'}</TableCell>
                  <TableCell>{i.admin_name || '-'}</TableCell>
                </TableRow>); })}
              </TableBody>
            </Table></div></>)}
        </CardContent>
      </Card>
    </div>
  );
}
