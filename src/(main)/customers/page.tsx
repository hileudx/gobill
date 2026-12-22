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
function Inner(){
  const sp = useSearchParams()[0]; const status=sp?.get('status')||'', koneksi=sp?.get('koneksi')||''; const kata=sp?.get('q')||'';
  const [data,setData]=React.useState<any>(null); const [err,setErr]=React.useState('');
  const key=[status,koneksi,kata,sp?.get('page')||''].join('|');
  React.useEffect(()=>{ const qs=new URLSearchParams(); if(status)qs.set('status',status); if(koneksi)qs.set('koneksi',koneksi); if(kata)qs.set('q',kata); const pg=sp?.get('page'); if(pg)qs.set('page',pg);
    apiFetch('/api/customers?'+qs.toString(),{credentials:'same-origin'}).then(async r=>{ const j=await r.json().catch(()=>({})); if(r.status===401){window.location.replace('/login');return;} if(!j.success){setErr(j.message||'Gagal memuat data.');return;} setData(j); }).catch(()=>setErr('Tidak dapat menghubungi server.')); },[key]);
  const rows=data?.rows||[], total=data?.total||0, page=data?.page||1, perPage=data?.perPage||25;
  const filterLabel=[status?`Status: ${status}`:'',koneksi?`Koneksi: ${koneksi}`:'',kata?`Cari: "${kata}"`:''].filter(Boolean).join(' • ');
  const title=status==='isolir'?'Pelanggan Isolir':status==='aktif'?'Pelanggan Aktif':'Semua Pelanggan';
  return (<div className="stagger space-y-6"><div>
    <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Pelanggan</p><h1 className="text-xl font-semibold sm:text-2xl">{title}</h1>
    <p className="text-sm text-muted-foreground">{filterLabel||'Semua pelanggan'} — {total} data</p>
    <form method="get" action="/customers" className="mt-4 flex w-full max-w-md flex-wrap gap-2">
      {status?<input type="hidden" name="status" value={status}/>:null}{koneksi?<input type="hidden" name="koneksi" value={koneksi}/>:null}
      <Input type="search" name="q" defaultValue={kata} placeholder="Cari nama, username PPPoE, WA, alamat…" aria-label="Cari pelanggan" className="min-w-0 flex-1"/>
      <button type="submit" className="inline-flex min-h-11 shrink-0 items-center rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground sm:min-h-0">Cari</button>
      {kata?<Link to={status||koneksi?`/customers?${new URLSearchParams({...(status?{status}:{}),...(koneksi?{koneksi}:{})}).toString()}`:'/customers'} className="inline-flex min-h-11 shrink-0 items-center rounded-md border px-3 text-sm sm:min-h-0">Hapus</Link>:null}
    </form></div>
  {err?<p className="text-sm text-destructive">{err}</p>:null}
  <Card><CardHeader><CardTitle>Daftar Pelanggan</CardTitle></CardHeader><CardContent>
    {!data&&!err?<p className="text-sm text-muted-foreground">Memuat…</p>:rows.length===0?<div className="rounded-md border border-dashed p-8 text-center text-sm text-muted-foreground">{kata?`Tidak ada pelanggan yang cocok dengan "${kata}".`:'Belum ada pelanggan.'}</div>:(
      <div className="overflow-x-auto"><Table><TableHeader><TableRow><TableHead>Pelanggan</TableHead><TableHead>PPPoE / Paket</TableHead><TableHead>Router</TableHead><TableHead>WA</TableHead><TableHead>Status</TableHead><TableHead>Koneksi</TableHead><TableHead className="text-right">Aksi</TableHead></TableRow></TableHeader>
      <TableBody>{rows.map((r:any)=>(<TableRow key={r.id}>
        <TableCell><div className="font-medium">{r.nama_pelanggan}</div><div className="text-xs text-muted-foreground">{r.alamat||'-'}</div></TableCell>
        <TableCell><div className="font-mono text-xs">{r.pppoe_username||'-'}</div><div className="text-xs">{r.package_name||'-'}{r.package_price?` • ${rupiah(r.package_price)}`:''}</div></TableCell>
        <TableCell>{r.router_name||'-'}</TableCell><TableCell>{r.whatsapp||'-'}</TableCell>
        <TableCell>{r.status==='isolir'?<Badge variant="destructive">Isolir</Badge>:<Badge>Aktif</Badge>}</TableCell>
        <TableCell>{r.status_koneksi==='online'?<Badge variant="secondary">Online</Badge>:<Badge variant="outline">Offline</Badge>}{r.ip?<div className="text-xs text-muted-foreground">{r.ip}</div>:null}</TableCell>
        <TableCell className="text-right"><CustomerActions row={r}/></TableCell></TableRow>))}</TableBody></Table></div>)}
    <Pagination basePath="/customers" params={{...(status?{status}:{}),...(koneksi?{koneksi}:{}),...(kata?{q:kata}:{})}} page={page} perPage={perPage} total={total}/>
  </CardContent></Card></div>);
}
export default function CustomersPage(){ return <React.Suspense fallback={<p className="text-sm text-muted-foreground">Memuat…</p>}><Inner/></React.Suspense>; }
