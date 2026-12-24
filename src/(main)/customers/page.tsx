"use client";
// @ts-nocheck
import { apiFetch } from '@/lib/client/api';
import * as React from 'react';
import { Link } from '@/lib/router';
import { useSearchParams } from '@/lib/router';
import { Input } from '@/components/ui/input';
import { rupiah } from '@/lib/client/format';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import CustomerActions from './CustomerActions';
import Pagination from '@/components/shared/Pagination';
import CategoryTabs from '@/components/shared/CategoryTabs';
import CustomerNameLink from '@/components/shared/CustomerNameLink';
import { DensityToggle, STICKY_ACTION_CELL, STICKY_ACTION_HEAD, densityTableClass, useTableDensity } from '@/components/shared/TableDensity';
import { Button } from '@/components/ui/button';
import { Download } from 'lucide-react';
function Inner(){
  const sp = useSearchParams()[0]; const status=sp?.get('status')||'', koneksi=sp?.get('koneksi')||''; const kata=sp?.get('q')||'';
  const [density,setDensity]=useTableDensity();
  const [data,setData]=React.useState<any>(null); const [err,setErr]=React.useState(''); const [canView,setCanView]=React.useState(false);
  const key=[status,koneksi,kata,sp?.get('page')||''].join('|');
  React.useEffect(()=>{ apiFetch('/api/me',{credentials:'same-origin'}).then(r=>r.json()).then((j:any)=>{ const perms=j?.permissions||[]; setCanView(perms.includes('customers.view')||j?.user?.role==='super_admin'); }).catch(()=>{}); },[]);
  React.useEffect(()=>{ const qs=new URLSearchParams(); if(status)qs.set('status',status); if(koneksi)qs.set('koneksi',koneksi); if(kata)qs.set('q',kata); const pg=sp?.get('page'); if(pg)qs.set('page',pg);
    apiFetch('/api/customers?'+qs.toString(),{credentials:'same-origin'}).then(async r=>{ const j=await r.json().catch(()=>({})); if(r.status===401){window.location.replace('/login');return;} if(!j.success){setErr(j.message||'Gagal memuat data.');return;} setData(j); }).catch(()=>setErr('Tidak dapat menghubungi server.')); },[key]);
  const rows=data?.rows||[], total=data?.total||0, page=data?.page||1, perPage=data?.perPage||25;
  const filterLabel=[status?`Status: ${status}`:'',koneksi?`Koneksi: ${koneksi}`:'',kata?`Cari: "${kata}"`:''].filter(Boolean).join(' • ');
  const title=status==='isolir'?'Pelanggan Isolir':status==='aktif'?'Pelanggan Aktif':'Semua Pelanggan';
  // Tab kategori sinkron dengan query `status` yang sama dengan sidebar;
  // pencarian (q) & filter koneksi dipertahankan, halaman direset ke pertama.
  const tabHref=(st:string)=>{ const qs=new URLSearchParams(); if(st)qs.set('status',st); if(koneksi)qs.set('koneksi',koneksi); if(kata)qs.set('q',kata); const t=qs.toString(); return '/customers'+(t?'?'+t:''); };
  const tabs=[{label:'Semua',href:tabHref(''),active:!status},{label:'Aktif',href:tabHref('aktif'),active:status==='aktif'},{label:'Isolir',href:tabHref('isolir'),active:status==='isolir'}];
  return (<div className="stagger space-y-6"><div>
    <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Pelanggan</p><h1 className="text-xl font-semibold sm:text-2xl">{title}</h1>
    <p className="text-sm text-muted-foreground">{filterLabel||'Semua pelanggan'} — {total} data</p>
    <div className="mt-4"><CategoryTabs label="Kategori pelanggan" items={tabs}/></div>
    <form method="get" action="/customers" className="mt-4 flex w-full max-w-md flex-wrap gap-2">
      {status?<input type="hidden" name="status" value={status}/>:null}{koneksi?<input type="hidden" name="koneksi" value={koneksi}/>:null}
      <Input type="search" name="q" defaultValue={kata} placeholder="Cari nama, username PPPoE, WA, alamat…" aria-label="Cari pelanggan" className="min-w-0 flex-1"/>
      <button type="submit" className="inline-flex min-h-11 shrink-0 items-center rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground sm:min-h-0">Cari</button>
      {kata?<Link to={status||koneksi?`/customers?${new URLSearchParams({...(status?{status}:{}),...(koneksi?{koneksi}:{})}).toString()}`:'/customers'} className="inline-flex min-h-11 shrink-0 items-center rounded-md border px-3 text-sm sm:min-h-0">Hapus</Link>:null}
      {canView?<Button type="button" variant="outline" asChild title="Unduh CSV semua pelanggan sesuai kategori/filter/pencarian aktif"><a href={'/api/customers/export'+(()=>{ const qs=new URLSearchParams(); if(status)qs.set('status',status); if(koneksi)qs.set('koneksi',koneksi); if(kata)qs.set('q',kata); const t=qs.toString(); return t?'?'+t:''; })()} download><Download className="h-4 w-4"/>Ekspor CSV</a></Button>:null}
    </form></div>
  {err?<p className="text-sm text-destructive">{err}</p>:null}
  <Card><CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2"><CardTitle>Daftar Pelanggan</CardTitle><DensityToggle density={density} onChange={setDensity}/></CardHeader><CardContent>
    {!data&&!err?<p className="text-sm text-muted-foreground">Memuat…</p>:rows.length===0?<div className="rounded-md border border-dashed p-8 text-center text-sm text-muted-foreground">{kata?`Tidak ada pelanggan yang cocok dengan "${kata}".`:'Belum ada pelanggan.'}</div>:(
      <>{/* Desktop (>=md): tabel, kolom Aksi sticky kanan */}
      <div className="hidden overflow-x-auto md:block"><Table className={densityTableClass(density)}><TableHeader><TableRow><TableHead>Pelanggan</TableHead><TableHead>PPPoE / Paket</TableHead><TableHead>Router</TableHead><TableHead>WA</TableHead><TableHead>Status</TableHead><TableHead>Koneksi</TableHead><TableHead className={STICKY_ACTION_HEAD}>Aksi</TableHead></TableRow></TableHeader>
      <TableBody>{rows.map((r:any)=>(<TableRow key={r.id}>
        <TableCell className="max-w-[220px] whitespace-normal break-words"><CustomerNameLink id={r.id} name={r.nama_pelanggan}/><div className="text-xs text-muted-foreground">{r.alamat||'-'}</div></TableCell>
        <TableCell><div className="font-mono text-xs">{r.pppoe_username||'-'}</div><div className="text-xs">{r.package_name||'-'}{r.package_price?` • ${rupiah(r.package_price)}`:''}</div></TableCell>
        <TableCell>{r.router_name||'-'}</TableCell><TableCell>{r.whatsapp||'-'}</TableCell>
        <TableCell><div className="flex flex-wrap gap-1">{r.status==='isolir'?<Badge variant="destructive">Isolir</Badge>:<Badge>Aktif</Badge>}{Number(r.sync_pending||0)>0?<Badge variant="outline" title="Sinkronisasi MikroTik pending/gagal — lihat menu Cron">Sinkron pending</Badge>:null}</div></TableCell>
        <TableCell>{r.status_koneksi==='online'?<Badge variant="secondary">Online</Badge>:<Badge variant="outline">Offline</Badge>}{r.ip?<div className="text-xs text-muted-foreground">{r.ip}</div>:null}</TableCell>
        <TableCell className={STICKY_ACTION_CELL}><CustomerActions row={r}/></TableCell></TableRow>))}</TableBody></Table></div>
      {/* Mobile (<md): kartu per baris, tanpa geser horizontal */}
      <div className="space-y-3 md:hidden">{rows.map((r:any)=>(
        <div key={r.id} className="rounded-xl border p-3">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0"><CustomerNameLink id={r.id} name={r.nama_pelanggan} className="break-words"/><div className="text-xs text-muted-foreground">{r.alamat||'-'}</div></div>
            <div className="flex shrink-0 flex-col items-end gap-1">{r.status==='isolir'?<Badge variant="destructive">Isolir</Badge>:<Badge>Aktif</Badge>}{Number(r.sync_pending||0)>0?<Badge variant="outline">Sinkron pending</Badge>:null}{r.status_koneksi==='online'?<Badge variant="secondary">Online</Badge>:<Badge variant="outline">Offline</Badge>}</div>
          </div>
          <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
            <div><dt className="text-muted-foreground">Paket</dt><dd className="font-medium">{r.package_name||'-'}{r.package_price?` • ${rupiah(r.package_price)}`:''}</dd></div>
            <div><dt className="text-muted-foreground">PPPoE</dt><dd className="font-mono">{r.pppoe_username||'-'}</dd></div>
            <div><dt className="text-muted-foreground">Router</dt><dd>{r.router_name||'-'}</dd></div>
            <div><dt className="text-muted-foreground">WA</dt><dd>{r.whatsapp||'-'}</dd></div>
            {r.ip?<div><dt className="text-muted-foreground">IP</dt><dd>{r.ip}</dd></div>:null}
          </dl>
          <div className="mt-3 flex items-center justify-between gap-2">
            <a href={'/customers/detail?id='+r.id} className="inline-flex min-h-11 items-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground">Detail Pelanggan</a>
            <CustomerActions row={r}/>
          </div>
        </div>))}</div></>)}
    <Pagination basePath="/customers" params={{...(status?{status}:{}),...(koneksi?{koneksi}:{}),...(kata?{q:kata}:{})}} page={page} perPage={perPage} total={total}/>
  </CardContent></Card></div>);
}
export default function CustomersPage(){ return <React.Suspense fallback={<p className="text-sm text-muted-foreground">Memuat…</p>}><Inner/></React.Suspense>; }
