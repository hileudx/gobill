// @ts-nocheck
import Link from 'next/link';
import { initDb, q, q1 } from '@/lib/server/db';
import { Input } from '@/components/ui/input';
import { rupiah } from '@/lib/server/helpers';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import CustomerActions from './CustomerActions';
import Pagination from '@/components/shared/Pagination';
export const metadata = { title: 'Pelanggan' };
export const dynamic = 'force-dynamic';
export default async function CustomersPage({ searchParams }: any) {
  await initDb();
  const sp = (await searchParams) || {};
  const status = sp.status, koneksi = sp.koneksi;
  const kata = String(sp.q || '').trim();
  const where: string[] = [], params: any[] = [];
  if (status === 'aktif' || status === 'isolir') { where.push('c.status = ?'); params.push(status); }
  if (koneksi === 'online' || koneksi === 'offline') { where.push('c.status_koneksi = ?'); params.push(koneksi); }
  if (kata) { const like = '%' + kata.replace(/[%_\\]/g, '\\$&') + '%'; where.push("(c.nama_pelanggan LIKE ? ESCAPE '\\' OR c.pppoe_username LIKE ? ESCAPE '\\' OR c.whatsapp LIKE ? ESCAPE '\\' OR c.alamat LIKE ? ESCAPE '\\')"); params.push(like, like, like, like); }
  const whereSql = where.length ? ' WHERE ' + where.join(' AND ') : '';
  const PER_PAGE = 25;
  const total = Number((await q1(`SELECT COUNT(*) as c FROM customers c${whereSql}`, ...params))?.c ?? 0);
  const totalPages = Math.max(1, Math.ceil(total / PER_PAGE));
  const page = Math.min(Math.max(1, parseInt(String(sp.page || '1'), 10) || 1), totalPages);
  const offset = (page - 1) * PER_PAGE;
  const rows = await q(`SELECT c.*, p.nama_paket as package_name, p.harga as package_price, r.lokasi_site as router_name FROM customers c LEFT JOIN packages p ON p.id=c.package_id LEFT JOIN routers r ON r.id=c.router_id${whereSql} ORDER BY c.id DESC LIMIT ? OFFSET ?`, ...params, PER_PAGE, offset);
  const routers = await q('SELECT * FROM routers ORDER BY lokasi_site ASC, id DESC');
  const packages = await q('SELECT * FROM packages ORDER BY nama_paket ASC');
  const filterLabel = [status ? `Status: ${status}` : '', koneksi ? `Koneksi: ${koneksi}` : '', kata ? `Cari: "${kata}"` : ''].filter(Boolean).join(' • ');
  const title = status === 'isolir' ? 'Pelanggan Isolir' : status === 'aktif' ? 'Pelanggan Aktif' : 'Semua Pelanggan';
  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Pelanggan</p>
        <h1 className="text-xl font-semibold sm:text-2xl">{title}</h1>
        <p className="text-sm text-muted-foreground">{filterLabel || 'Semua pelanggan'} — {total} data</p>
        <form method="get" action="/customers" className="mt-4 flex w-full max-w-md flex-wrap gap-2">
          {status ? <input type="hidden" name="status" value={status} /> : null}
          {koneksi ? <input type="hidden" name="koneksi" value={koneksi} /> : null}
          <Input type="search" name="q" defaultValue={kata} placeholder="Cari nama, username PPPoE, WA, alamat…" aria-label="Cari pelanggan" className="min-w-0 flex-1" />
          <button type="submit" className="inline-flex min-h-11 shrink-0 items-center rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground sm:min-h-0">Cari</button>
          {kata ? <Link href={status || koneksi ? `/customers?${new URLSearchParams({ ...(status ? { status } : {}), ...(koneksi ? { koneksi } : {}) }).toString()}` : '/customers'} className="inline-flex min-h-11 shrink-0 items-center rounded-md border px-3 text-sm sm:min-h-0">Hapus</Link> : null}
        </form>
      </div>
      <Card>
        <CardHeader><CardTitle>Daftar Pelanggan</CardTitle></CardHeader>
        <CardContent>
          {rows.length === 0 ? <div className="rounded-md border border-dashed p-8 text-center text-sm text-muted-foreground">{kata ? `Tidak ada pelanggan yang cocok dengan "${kata}".` : 'Belum ada pelanggan.'}</div> : (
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
          <Pagination basePath="/customers" params={{ ...(status ? { status } : {}), ...(koneksi ? { koneksi } : {}), ...(kata ? { q: kata } : {}) }} page={page} perPage={PER_PAGE} total={total} />
        </CardContent>
      </Card>
    </div>
  );
}
