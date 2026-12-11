// @ts-nocheck
import { initDb, q } from '@/lib/server/db';
import { syncConnectionsBestEffort } from '@/lib/server/services';
import { rupiah } from '@/lib/server/helpers';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import CustomerActions from './CustomerActions';
export const metadata = { title: 'Pelanggan' };
export const dynamic = 'force-dynamic';
export default async function CustomersPage({ searchParams }: any) {
  await initDb();
  await syncConnectionsBestEffort(); // GET langsung ke MikroTik agar status segar
  const sp = (await searchParams) || {};
  const status = sp.status, koneksi = sp.koneksi;
  const where: string[] = [], params: any[] = [];
  if (status === 'aktif' || status === 'isolir') { where.push('c.status = ?'); params.push(status); }
  if (koneksi === 'online' || koneksi === 'offline') { where.push('c.status_koneksi = ?'); params.push(koneksi); }
  let sql = `SELECT c.*, p.nama_paket as package_name, p.harga as package_price, r.lokasi_site as router_name FROM customers c LEFT JOIN packages p ON p.id=c.package_id LEFT JOIN routers r ON r.id=c.router_id`;
  if (where.length) sql += ' WHERE ' + where.join(' AND ');
  sql += ' ORDER BY c.id DESC';
  const rows = await q(sql, ...params);
  const routers = await q('SELECT * FROM routers ORDER BY lokasi_site ASC, id DESC');
  const packages = await q('SELECT * FROM packages ORDER BY nama_paket ASC');
  const filterLabel = [status ? `Status: ${status}` : '', koneksi ? `Koneksi: ${koneksi}` : ''].filter(Boolean).join(' • ');
  const title = status === 'isolir' ? 'Pelanggan Isolir' : status === 'aktif' ? 'Pelanggan Aktif' : 'Semua Pelanggan';
  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Pelanggan</p>
        <h1 className="text-2xl font-semibold">{title}</h1>
        <p className="text-sm text-muted-foreground">{filterLabel || 'Semua pelanggan'} — {rows.length} data</p>
      </div>
      <Card>
        <CardHeader><CardTitle>Daftar Pelanggan</CardTitle><CardDescription>Indikator koneksi langsung dari MikroTik (diperbarui tiap halaman dibuka)</CardDescription></CardHeader>
        <CardContent>
          {rows.length === 0 ? <div className="rounded-md border border-dashed p-8 text-center text-sm text-muted-foreground">Belum ada pelanggan.</div> : (
            <div className="overflow-x-auto"><Table>
              <TableHeader><TableRow><TableHead>Pelanggan</TableHead><TableHead>PPPoE / Paket</TableHead><TableHead>Router</TableHead><TableHead>WA</TableHead><TableHead>Status</TableHead><TableHead>Koneksi</TableHead><TableHead className="text-right">Aksi</TableHead></TableRow></TableHeader>
              <TableBody>{rows.map((r:any)=>(
                <TableRow key={r.id}>
                  <TableCell><div className="font-medium">{r.nama_pelanggan}</div><div className="text-xs text-muted-foreground">{r.alamat||'-'}</div></TableCell>
                  <TableCell><div className="font-mono text-xs">{r.pppoe_username||'-'}</div><div className="text-xs">{r.package_name||'-'}{r.package_price?` • ${rupiah(r.package_price)}`:''}</div></TableCell>
                  <TableCell>{r.router_name||'-'}</TableCell>
                  <TableCell>{r.whatsapp||'-'}</TableCell>
                  <TableCell>{r.status==='isolir'?<Badge variant="destructive">Isolir</Badge>:<Badge>Aktif</Badge>}</TableCell>
                  <TableCell>{r.status_koneksi==='online'?<Badge variant="secondary">Online</Badge>:<Badge variant="outline">Offline</Badge>}{r.ip?<div className="text-xs text-muted-foreground">{r.ip}</div>:null}</TableCell>
                  <TableCell className="text-right"><CustomerActions row={r} routers={routers} packages={packages} /></TableCell>
                </TableRow>
              ))}</TableBody>
            </Table></div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
