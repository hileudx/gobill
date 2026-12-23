"use client";
// @ts-nocheck
import { apiFetch } from '@/lib/client/api';
import * as React from 'react';
import { useSearchParams } from '@/lib/router';
import { rupiah } from '@/lib/client/format';
import MassForm from './MassForm';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
function Inner(){
  const sp = useSearchParams()[0]; const [d,setD]=React.useState<any>(null); const [err,setErr]=React.useState('');
  const key=(sp?.toString()||'');
  React.useEffect(()=>{ apiFetch('/api/invoices/massdata?'+(sp?.toString()||''),{credentials:'same-origin'}).then(async r=>{ const j=await r.json().catch(()=>({})); if(r.status===401){window.location.replace('/login');return;} if(r.status===403){window.location.replace('/dashboard');return;} if(!j.success){setErr(j.message||'Gagal memuat data.');return;} setD(j); }).catch(()=>setErr('Tidak dapat menghubungi server.')); },[key]);
  const belum=d?.belum||[];
  return (<div className="stagger space-y-6"><div><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Keuangan</p><h1 className="text-xl font-semibold sm:text-2xl">Buat Tagihan</h1><p className="text-sm text-muted-foreground">Buat tagihan untuk pelanggan yang belum memiliki tagihan pada periode terpilih.</p></div>
  {err?<p className="text-sm text-destructive">{err}</p>:!d?<p className="text-sm text-muted-foreground">Memuat…</p>:(<>
  <MassForm periode={d.periode} batas={d.batas} scope={d.scope} opts={d.opts||[]} tglDefault={d.tglDefault} waOn={d.waOn} count={d.count||0}/>
  <Card><CardHeader><CardTitle>Belum Ada Tagihan — {d.periode}</CardTitle><CardDescription>{belum.length} pelanggan • total {rupiah(d.belumTotal||0)} • scope: {d.scope}</CardDescription></CardHeader><CardContent>
  {belum.length===0?<p className="text-sm text-muted-foreground">Semua pelanggan dalam scope sudah memiliki tagihan periode ini.</p>:<div className="overflow-x-auto"><Table><TableHeader><TableRow><TableHead>Pelanggan</TableHead><TableHead>Paket</TableHead><TableHead>Harga</TableHead><TableHead>Status</TableHead><TableHead>WA</TableHead></TableRow></TableHeader><TableBody>
  {belum.map((r:any)=>(<TableRow key={r.id}><TableCell className="font-medium">{r.nama_pelanggan}</TableCell><TableCell>{r.nama_paket}</TableCell><TableCell>{rupiah(r.harga)}</TableCell><TableCell>{r.cstatus}</TableCell><TableCell>{r.whatsapp||'-'}</TableCell></TableRow>))}
  </TableBody></Table></div>}
  </CardContent></Card></>)}</div>);
}
export default function Page(){ return <React.Suspense fallback={<p className="text-sm text-muted-foreground">Memuat…</p>}><Inner/></React.Suspense>; }
