"use client";
// @ts-nocheck
import { apiFetch } from '@/lib/client/api';
import * as React from 'react';
import RouterForm from './RouterForm';
import RouterActions from './RouterActions';
import AddDialog from '@/components/shared/AddDialog';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { labelStatusRouter } from '@/lib/client/labels';
import { formatTanggalWaktu } from '@/lib/client/format';
export default function Page(){
  const [d,setD]=React.useState<any>(null); const [err,setErr]=React.useState('');
  React.useEffect(()=>{ apiFetch('/api/routers/data',{credentials:'same-origin'}).then(async r=>{ const j=await r.json().catch(()=>({})); if(r.status===401){window.location.replace('/login');return;} if(r.status===403){window.location.replace('/dashboard');return;} if(!j.success){setErr(j.message||'Gagal memuat data.');return;} setD(j); }).catch(()=>setErr('Tidak dapat menghubungi server.')); },[]);
  const rows=d?.rows||[];
  return (<div className="stagger space-y-6"><div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Pengaturan</p><h1 className="text-xl font-semibold sm:text-2xl">Router MikroTik</h1><p className="text-sm text-muted-foreground">Kelola koneksi MikroTik (API RouterOS) & port remote pelanggan.</p></div><AddDialog buttonLabel="Tambah Router" title="Tambah Router">{({close}:any)=><RouterForm onSuccess={close} onCancel={close}/>}</AddDialog></div>
  {err?<p className="text-sm text-destructive">{err}</p>:null}
  <Card><CardHeader><CardTitle>Daftar Router</CardTitle><CardDescription>{rows.length} router</CardDescription></CardHeader><CardContent>
  {!d&&!err?<p className="text-sm text-muted-foreground">Memuat…</p>:rows.length===0?<p className="text-sm text-muted-foreground">Belum ada router.</p>:<div className="overflow-x-auto"><Table><TableHeader><TableRow><TableHead>Lokasi</TableHead><TableHead>IP / Port API</TableHead><TableHead>Username</TableHead><TableHead>Port Remote</TableHead><TableHead>Status</TableHead><TableHead className="text-right">Aksi</TableHead></TableRow></TableHeader><TableBody>
  {rows.map((r:any)=>(<TableRow key={r.id}><TableCell className="font-medium">{r.lokasi_site||'-'}</TableCell><TableCell className="font-mono text-xs">{r.ip_address}:{r.api_port||8728}</TableCell><TableCell>{r.api_username||'-'}</TableCell><TableCell>{r.remote_port||18080}</TableCell><TableCell>{r.status==='online'?<Badge>Online</Badge>:r.status==='offline'?<Badge variant="destructive">Offline</Badge>:<Badge variant="outline">{labelStatusRouter(r.status)}</Badge>}<div className="text-xs text-muted-foreground">{r.last_check?formatTanggalWaktu(r.last_check):''}</div></TableCell><TableCell className="text-right"><RouterActions row={r}/></TableCell></TableRow>))}
  </TableBody></Table></div>}
  </CardContent></Card></div>);
}
