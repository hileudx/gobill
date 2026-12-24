"use client";
// @ts-nocheck
import { apiFetch } from '@/lib/client/api';
import * as React from 'react';
import UserForm from './UserForm';
import UserActions from './UserActions';
import AddDialog from '@/components/shared/AddDialog';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
export default function Page(){
  const [d,setD]=React.useState<any>(null); const [err,setErr]=React.useState('');
  React.useEffect(()=>{ apiFetch('/api/users/data',{credentials:'same-origin'}).then(async r=>{ const j=await r.json().catch(()=>({})); if(r.status===401){window.location.replace('/login');return;} if(r.status===403){window.location.replace('/dashboard');return;} if(!j.success){setErr(j.message||'Gagal memuat data.');return;} setD(j); }).catch(()=>setErr('Tidak dapat menghubungi server.')); },[]);
  const rows=d?.rows||[], meId=d?.meId;
  return (<div className="stagger space-y-6"><div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Pengguna</p><h1 className="text-xl font-semibold sm:text-2xl">Pengguna</h1><p className="text-sm text-muted-foreground">Kelola akun Super Admin, Admin & Teknisi — permission bisa diatur per pengguna.</p></div>{d&&d.canManage!==false?<AddDialog buttonLabel="Tambah Pengguna" title="Tambah Pengguna" contentClassName="sm:max-w-3xl">{({close}:any)=><UserForm onSuccess={close} onCancel={close}/>}</AddDialog>:null}</div>
  {err?<p className="text-sm text-destructive">{err}</p>:null}
  <Card><CardHeader><CardTitle>Daftar Pengguna</CardTitle><CardDescription>{rows.length} pengguna</CardDescription></CardHeader><CardContent>
  {!d&&!err?<p className="text-sm text-muted-foreground">Memuat…</p>:<div className="overflow-x-auto"><Table><TableHeader><TableRow><TableHead>Nama</TableHead><TableHead>Username</TableHead><TableHead>Role</TableHead><TableHead className="text-right">Aksi</TableHead></TableRow></TableHeader><TableBody>
  {rows.map((r:any)=>(<TableRow key={r.id}><TableCell className="font-medium">{r.name}{r.id===meId?' (Anda)':''}</TableCell><TableCell className="font-mono text-xs">{r.username}</TableCell><TableCell>{r.role==='super_admin'?<Badge>Super Admin</Badge>:r.role==='admin'?<Badge variant="outline">Admin</Badge>:<Badge variant="secondary">Teknisi</Badge>}</TableCell><TableCell className="text-right">{r.id!==meId&&d.canManage!==false?<UserActions row={r}/>:<span className="text-xs text-muted-foreground">—</span>}</TableCell></TableRow>))}
  </TableBody></Table></div>}</CardContent></Card></div>);
}
