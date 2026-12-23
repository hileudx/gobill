"use client";
// @ts-nocheck
import { apiFetch } from '@/lib/client/api';
import * as React from 'react';
import { useSearchParams } from '@/lib/router';
import { rupiah, formatTanggal, formatTanggalWaktu } from '@/lib/client/format';
import { labelMetode } from '@/lib/client/labels';
import InvoiceActions from './InvoiceActions';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import Pagination from '@/components/shared/Pagination';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
function Inner(){
  const sp = useSearchParams()[0];
  const filter=sp?.get('filter')||''; const page=Number(sp?.get('page')||'1')||1; const q=sp?.get('q')||''; const periode=sp?.get('periode')||'';
  const [d,setD]=React.useState<any>(null); const [err,setErr]=React.useState(''); const [canAdmin,setCanAdmin]=React.useState(false); const [canWa,setCanWa]=React.useState(false);
  const [qInput,setQInput]=React.useState(q); const [periodeInput,setPeriodeInput]=React.useState(periode);
  const key=filter+'|'+page+'|'+q+'|'+periode;
  React.useEffect(()=>{ setQInput(q); setPeriodeInput(periode); },[q,periode]);
  React.useEffect(()=>{ apiFetch('/api/me',{credentials:'same-origin'}).then(r=>r.json()).then((j:any)=>{const perms=j?.permissions||[]; setCanAdmin(perms.includes('invoices.pay')); setCanWa(perms.includes('wa.send')||j?.user?.role==='super_admin');}).catch(()=>{});
    const qs=new URLSearchParams(); qs.set('page',String(page)); if(filter)qs.set('filter',filter); if(q)qs.set('q',q); if(periode)qs.set('periode',periode);
    apiFetch('/api/invoices/data?'+qs.toString(),{credentials:'same-origin'}).then(async r=>{ const j=await r.json().catch(()=>({})); if(r.status===401){window.location.replace('/login');return;} if(!j.success){setErr(j.message||'Gagal memuat data.');return;} setD(j); }).catch(()=>setErr('Tidak dapat menghubungi server.')); },[key]);
  const rows=d?.rows||[], total=d?.total||0, perPage=d?.perPage||25, cur=d?.page||page, totalHariIni=d?.totalHariIni??null, summary=d?.summary||null, periodes=d?.periodes||[];
  const filterLabel={berjalan:'Tagihan Berjalan',lunas:'Tagihan Lunas',nunggak:'Tagihan Nunggak'}[filter]||'Semua Tagihan';
  return (<div className="stagger space-y-6"><div><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Keuangan</p><h1 className="text-xl font-semibold sm:text-2xl">{filterLabel}</h1><p className="text-sm text-muted-foreground">{total} tagihan — pilih kategori lewat menu sidebar.</p></div>
  {err?<p className="text-sm text-destructive">{err}</p>:null}
  {totalHariIni!==null?<Alert><AlertTitle>Total lunas hari ini</AlertTitle><AlertDescription className="text-lg font-semibold">{rupiah(totalHariIni)}</AlertDescription></Alert>:null}
  {summary?<div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
   {[{t:'Berjalan',n:summary.berjalanCount,v:summary.berjalanTotal},{t:'Jatuh tempo ≤7 hari',n:summary.jatuhTempoCount,v:summary.jatuhTempoTotal,extra:canWa?'reminder':undefined},{t:'Nunggak',n:summary.nunggakCount,v:summary.nunggakTotal,extra:summary.nunggakPelanggan!=null?`${summary.nunggakPelanggan} pelanggan`:undefined},{t:'Lunas hari ini',n:null,v:summary.lunasHariIni}].map((c:any)=>(<Card key={c.t}><CardHeader className="pb-2"><CardDescription>{c.t}</CardDescription><CardTitle className="text-lg">{rupiah(c.v)}{c.n!=null?` • ${c.n} tagihan`:''}</CardTitle>{c.extra==='reminder'?<a href="/reminder" className="text-xs font-medium text-primary underline">Kirim Reminder WA</a>:c.extra?<p className="text-xs text-muted-foreground">{c.extra}</p>:null}</CardHeader></Card>))}
  </div>:null}
  <form method="get" action="/invoices" className="flex flex-wrap items-end gap-2">
   {filter?<input type="hidden" name="filter" value={filter}/>:null}
   <div className="min-w-[200px] flex-1 space-y-1"><Label htmlFor="inv-q">Cari</Label><Input id="inv-q" name="q" value={qInput} onChange={(e:any)=>setQInput(e.target.value)} placeholder="Nama / nomor tagihan / no. WA"/></div>
   <div className="space-y-1 w-[170px]"><Label htmlFor="inv-periode">Periode</Label><select id="inv-periode" name="periode" value={periodeInput} onChange={(e:any)=>setPeriodeInput(e.target.value)} className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm"><option value="">Semua periode</option>{periodes.map((pp:any)=><option key={pp} value={pp}>{pp}</option>)}</select></div>
   <Button type="submit" size="sm">Terapkan</Button>
   {(q||periode)?<a className="text-sm underline" href={filter?`/invoices?filter=${filter}`:'/invoices'}>Reset</a>:null}
  </form>
  <Card><CardHeader><CardTitle>{filterLabel}</CardTitle><CardDescription>Nominal, status pembayaran & tanggal lunas</CardDescription></CardHeader><CardContent>
  {!d&&!err?<p className="text-sm text-muted-foreground">Memuat…</p>:rows.length===0?<p className="text-sm text-muted-foreground">Tidak ada tagihan pada kategori / pencarian ini.</p>:<><div className="overflow-x-auto"><Table><TableHeader><TableRow><TableHead>Nomor / Periode</TableHead><TableHead>Pelanggan</TableHead><TableHead>Jatuh Tempo</TableHead><TableHead>Nominal</TableHead><TableHead>Status</TableHead>{filter==='lunas'||filter===''?(<><TableHead>Lunas</TableHead><TableHead>Oleh</TableHead><TableHead>Metode</TableHead></>):null}<TableHead className="text-right">Aksi</TableHead></TableRow></TableHeader><TableBody>
  {rows.map((r:any)=>{ const paid=['paid','lunas'].includes(r.status); return (<TableRow key={r.id}>
  <TableCell><div className="font-mono text-xs">{r.nomor_tagihan}</div><div className="text-xs text-muted-foreground">{r.periode_bulan}</div></TableCell>
  <TableCell className="font-medium">{r.cname}</TableCell><TableCell>{formatTanggal(r.batas_bayar)}</TableCell><TableCell>{rupiah(r.total_tagihan)}</TableCell>
  <TableCell>{paid?<Badge>Lunas</Badge>:<Badge variant="destructive">{filter==='nunggak'?'Nunggak':'Belum Lunas'}</Badge>}</TableCell>
  {(filter==='lunas'||filter==='')?(<><TableCell>{formatTanggalWaktu(r.tanggal_bayar||r.tanggal_lunas)}</TableCell><TableCell>{r.admin_name||'-'}</TableCell><TableCell>{labelMetode(r.metode)}</TableCell></>):null}
  <TableCell className="text-right"><InvoiceActions row={r} canAdmin={canAdmin} canWa={canWa}/></TableCell></TableRow>); })}
  </TableBody></Table></div><Pagination basePath="/invoices" params={{ ...(filter?{filter}:{}), ...(q?{q}:{}), ...(periode?{periode}:{}) }} page={cur} perPage={perPage} total={total} /></>}
  </CardContent></Card></div>);
}
export default function Page(){ return <React.Suspense fallback={<p className="text-sm text-muted-foreground">Memuat…</p>}><Inner/></React.Suspense>; }
