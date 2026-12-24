"use client";
import { apiFetch } from '@/lib/client/api';
import * as React from 'react'; import { toast } from 'sonner'; import { useRouter } from '@/lib/router';
import { Pencil, Trash2, Wifi } from 'lucide-react';
import { Button } from "@/components/ui/button"; import { Input } from "@/components/ui/input"; import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { refreshPage } from '@/lib/refresh';
export default function RouterActions({row}:any){
 const router = useRouter(); const [open,setOpen]=React.useState(false); const [busy,setBusy]=React.useState(false);
 const [f,setF]=React.useState({name:row.lokasi_site||'',ip:row.ip_address||'',username:row.api_username||'',password:'',port:String(row.api_port||8728),remote_port:String(row.remote_port||18080)});
 const set=(k:string,v:string)=>setF((s:any)=>({...s,[k]:v}));
 async function act(url:string,body:any,method='POST'){ setBusy(true); try{ const r=await apiFetch(url,{method,headers:{'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined}); const d=await r.json().catch(()=>({})); if(!r.ok||d.success===false){toast.error(d.message||'Gagal');return false;} toast.success(d.message||'OK'); refreshPage(); return true; }catch{toast.error('Gagal');return false;} finally{setBusy(false);} }
 return (<div className="flex items-center justify-end gap-1">
 <Button size="icon-sm" variant="outline" title="Tes koneksi" aria-label={`Tes koneksi router ${row.lokasi_site||row.ip_address}`} disabled={busy} onClick={()=>act('/api/mikrotik_test',{router_id:row.id})}><Wifi className="h-4 w-4"/></Button>
 <Dialog open={open} onOpenChange={setOpen}><DialogTrigger asChild><Button size="icon-sm" variant="outline" title="Ubah" aria-label={`Ubah router ${row.lokasi_site||row.ip_address}`}><Pencil className="h-4 w-4"/></Button></DialogTrigger>
 <DialogContent><DialogHeader><DialogTitle>Ubah Router</DialogTitle><DialogDescription>{row.lokasi_site||row.ip_address} — kosongkan password bila tidak diubah.</DialogDescription></DialogHeader>
 <form onSubmit={async e=>{e.preventDefault(); if(await act('/api/routers',{...f,id:row.id})) setOpen(false);}} className="space-y-3">
 <div className="space-y-1.5"><Label htmlFor={"re-name"+row.id}>Lokasi / Site</Label><Input id={"re-name"+row.id} value={f.name} onChange={e=>set('name',e.target.value)} required/></div>
 <div className="grid gap-3 sm:grid-cols-2"><div className="space-y-1.5"><Label>IP Address</Label><Input value={f.ip} onChange={e=>set('ip',e.target.value)} required/></div><div className="space-y-1.5"><Label>Username API</Label><Input value={f.username} onChange={e=>set('username',e.target.value)} required/></div></div>
 <div className="grid gap-3 sm:grid-cols-3"><div className="space-y-1.5"><Label>Password (baru)</Label><Input type="password" value={f.password} onChange={e=>set('password',e.target.value)} placeholder="••••••"/></div><div className="space-y-1.5"><Label>Port API</Label><Input type="number" min="1" max="65535" value={f.port} onChange={e=>set('port',e.target.value)}/></div><div className="space-y-1.5"><Label>Port Remote</Label><Input type="number" min="1024" max="65535" value={f.remote_port} onChange={e=>set('remote_port',e.target.value)}/></div></div>
 <DialogFooter><Button type="button" variant="outline" onClick={()=>setOpen(false)}>Batal</Button><Button type="submit" disabled={busy}>Simpan</Button></DialogFooter></form></DialogContent></Dialog>
 <AlertDialog><AlertDialogTrigger asChild><Button size="icon-sm" variant="outline" title="Hapus" aria-label={`Hapus router ${row.lokasi_site||row.ip_address}`}><Trash2 className="h-4 w-4 text-destructive"/></Button></AlertDialogTrigger>
 <AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Hapus router?</AlertDialogTitle><AlertDialogDescription>Router {row.lokasi_site||row.ip_address} akan dihapus permanen.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>Batal</AlertDialogCancel><AlertDialogAction variant="destructive" onClick={()=>act(`/api/routers/${row.id}`,null,'DELETE')}>Hapus</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
 </div>);
}
