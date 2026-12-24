"use client";
// @ts-nocheck
import { apiFetch } from '@/lib/client/api';
import * as React from 'react';
import OltForm from './OltForm';
import OltActions from './OltActions';
import AddDialog from '@/components/shared/AddDialog';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
export default function Page(){
  const [d,setD]=React.useState<any>(null); const [err,setErr]=React.useState('');
  React.useEffect(()=>{ apiFetch('/api/olts/data',{credentials:'same-origin'}).then(async r=>{ const j=await r.json().catch(()=>({})); if(r.status===401){window.location.replace('/login');return;} if(r.status===403){window.location.replace('/dashboard');return;} if(!j.success){setErr(j.message||'Gagal memuat data.');return;} setD(j); }).catch(()=>setErr('Tidak dapat menghubungi server.')); },[]);
  const rows=d?.rows||[];
  return (<div className="stagger space-y-6"><div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Pengaturan</p><h1 className="text-xl font-semibold sm:text-2xl">OLT</h1><p className="text-sm text-muted-foreground">Daftar OLT dan akses remote lewat URL masing-masing.</p></div><AddDialog buttonLabel="Tambah OLT" title="Tambah OLT">{({close}:any)=><OltForm onSuccess={close} onCancel={close}/>}</AddDialog></div>
    {err?<p className="text-sm text-destructive">{err}</p>:null}
    <Card><CardHeader><CardTitle>Daftar OLT</CardTitle><CardDescription>{rows.length} OLT</CardDescription></CardHeader><CardContent>
    {!d&&!err?<p className="text-sm text-muted-foreground">Memuat…</p>:rows.length===0?<p className="text-sm text-muted-foreground">Belum ada OLT.</p>:<div className="overflow-x-auto"><Table><TableHeader><TableRow><TableHead>Nama OLT</TableHead><TableHead>Lokasi</TableHead><TableHead>URL Remote</TableHead><TableHead className="text-right">Aksi</TableHead></TableRow></TableHeader><TableBody>
    {rows.map((r:any)=>(<TableRow key={r.id}><TableCell className="font-medium">{r.nama_olt}</TableCell><TableCell>{r.lokasi||'-'}</TableCell><TableCell className="max-w-[280px] truncate font-mono text-xs">{r.url_remote||'-'}</TableCell><TableCell className="text-right"><OltActions row={r}/></TableCell></TableRow>))}
    </TableBody></Table></div>}
    </CardContent></Card></div>);
}
