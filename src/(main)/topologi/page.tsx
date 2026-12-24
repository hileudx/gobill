"use client";
// @ts-nocheck
import { apiFetch } from '@/lib/client/api';
import * as React from 'react';
import TopologiForm from './TopologiForm';
import TopologiActions from './TopologiActions';
import AddDialog from '@/components/shared/AddDialog';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
export default function Page(){
  const [d,setD]=React.useState<any>(null); const [err,setErr]=React.useState('');
  React.useEffect(()=>{ apiFetch('/api/topologi/data',{credentials:'same-origin'}).then(async r=>{ const j=await r.json().catch(()=>({})); if(r.status===401){window.location.replace('/login');return;} if(r.status===403){window.location.replace('/dashboard');return;} if(!j.success){setErr(j.message||'Gagal memuat data.');return;} setD(j); }).catch(()=>setErr('Tidak dapat menghubungi server.')); },[]);
  const rows=d?.rows||[];
  return (<div className="stagger space-y-6"><div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Jaringan</p><h1 className="text-xl font-semibold sm:text-2xl">Topologi ODP</h1><p className="text-sm text-muted-foreground">Titik ODP beserta koordinat lokasi.</p></div><AddDialog buttonLabel="Tambah ODP" title="Tambah ODP">{({close}:any)=><TopologiForm onSuccess={close} onCancel={close}/>}</AddDialog></div>
  {err?<p className="text-sm text-destructive">{err}</p>:null}
  <Card><CardHeader><CardTitle>Daftar ODP</CardTitle><CardDescription>{rows.length} ODP</CardDescription></CardHeader><CardContent>
  {!d&&!err?<p className="text-sm text-muted-foreground">Memuat…</p>:rows.length===0?<p className="text-sm text-muted-foreground">Belum ada ODP.</p>:<div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{rows.map((r:any)=>(<div key={r.id} className="rounded-lg border p-4"><div className="flex items-start justify-between gap-2"><div><div className="font-medium">{r.nama_odp}</div><div className="text-xs text-muted-foreground">{r.koordinat||'Koordinat belum diisi'}</div>{r.latitude?<div className="font-mono text-xs text-muted-foreground">{r.latitude}, {r.longitude}</div>:null}</div><TopologiActions row={r}/></div>{r.koordinat?<Button className="mt-3" size="sm" variant="outline" asChild><a href={'https://www.google.com/maps?q='+encodeURIComponent(r.koordinat)} target="_blank" rel="noreferrer">Buka di Maps</a></Button>:null}</div>))}</div>}
  </CardContent></Card></div>);
}
