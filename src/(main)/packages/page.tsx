"use client";
// @ts-nocheck
import { apiFetch } from '@/lib/client/api';
import * as React from 'react';
import PackageForm from './PackageForm';
import PackageActions from './PackageActions';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { rupiah } from '@/lib/client/format';
export default function Page(){
  const [d,setD]=React.useState<any>(null); const [err,setErr]=React.useState('');
  React.useEffect(()=>{ apiFetch('/api/packages/data',{credentials:'same-origin'}).then(async r=>{ const j=await r.json().catch(()=>({})); if(r.status===401){window.location.replace('/login');return;} if(r.status===403){window.location.replace('/dashboard');return;} if(!j.success){setErr(j.message||'Gagal memuat data.');return;} setD(j); }).catch(()=>setErr('Tidak dapat menghubungi server.')); },[]);
  const rows=d?.rows||[], profiles=d?.profiles||[];
  return (<div className="stagger space-y-6"><div><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Pengaturan</p><h1 className="text-xl font-semibold sm:text-2xl">Paket Internet</h1><p className="text-sm text-muted-foreground">Profil PPP di MikroTik disinkronkan sebagai pilihan paket.</p></div>
  {err?<p className="text-sm text-destructive">{err}</p>:null}
  {d?.error?<Alert variant="destructive"><AlertTitle>Profil MikroTik belum terbaca</AlertTitle><AlertDescription>{String(d.error)}</AlertDescription></Alert>:null}
  {profiles.length?<Alert><AlertTitle>Profil ditemukan: {profiles.length}</AlertTitle><AlertDescription>Sumber: {d.source||'-'}</AlertDescription></Alert>:null}
  <PackageForm profiles={profiles}/>
  <Card><CardHeader><CardTitle>Daftar Paket</CardTitle><CardDescription>{rows.length} paket</CardDescription></CardHeader><CardContent>
  {!d&&!err?<p className="text-sm text-muted-foreground">Memuat…</p>:rows.length===0?<p className="text-sm text-muted-foreground">Belum ada paket.</p>:<div className="overflow-x-auto"><Table><TableHeader><TableRow><TableHead>Nama Paket</TableHead><TableHead>Harga</TableHead><TableHead>Profile MikroTik</TableHead><TableHead className="text-right">Aksi</TableHead></TableRow></TableHeader><TableBody>
  {rows.map((r:any)=>(<TableRow key={r.id}><TableCell className="font-medium">{r.nama_paket}</TableCell><TableCell>{rupiah(r.harga)}</TableCell><TableCell><Badge variant="secondary">{r.profile_mikrotik||'default'}</Badge></TableCell><TableCell className="text-right"><PackageActions row={r} profiles={profiles}/></TableCell></TableRow>))}
  </TableBody></Table></div>}
  </CardContent></Card></div>);
}
