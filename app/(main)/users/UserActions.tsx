'use client';
// @ts-nocheck
import * as React from 'react'; import { toast } from 'sonner'; import { useRouter } from 'next/navigation';
import { Pencil, Trash2 } from 'lucide-react';
import { Button } from "@/components/ui/button"; import { Input } from "@/components/ui/input"; import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
export default function UserActions({row}:any){
 const router=useRouter(); const [open,setOpen]=React.useState(false); const [busy,setBusy]=React.useState(false);
 const [f,setF]=React.useState({name:row.name||'',username:row.username||'',password:'',role:row.role||'teknisi'});
 const set=(k:string,v:string)=>setF((s:any)=>({...s,[k]:v}));
 async function act(url:string,body:any,method='POST'){ setBusy(true); try{ const r=await fetch(url,{method,headers:{'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined}); const d=await r.json().catch(()=>({})); if(!r.ok||d.success===false){toast.error(d.message||'Gagal');return false;} toast.success(d.message||'OK'); router.refresh(); return true; }catch{toast.error('Gagal');return false;} finally{setBusy(false);} }
 return (<div className="flex items-center justify-end gap-1">
 <Dialog open={open} onOpenChange={setOpen}><DialogTrigger asChild><Button size="icon-sm" variant="outline" title="Ubah"><Pencil className="h-4 w-4"/></Button></DialogTrigger><DialogContent><DialogHeader><DialogTitle>Ubah Pengguna</DialogTitle></DialogHeader><form onSubmit={async e=>{e.preventDefault(); if(await act('/api/users',{...f,id:row.id})) setOpen(false);}} className="space-y-3"><div className="space-y-1.5"><Label>Nama</Label><Input value={f.name} onChange={e=>set('name',e.target.value)} required/></div><div className="grid gap-3 sm:grid-cols-2"><div className="space-y-1.5"><Label>Username</Label><Input value={f.username} onChange={e=>set('username',e.target.value)} required/></div><div className="space-y-1.5"><Label>Password (kosongkan bila tetap)</Label><Input type="password" value={f.password} onChange={e=>set('password',e.target.value)}/></div></div><div className="space-y-1.5"><Label>Role</Label><Select value={f.role} onValueChange={v=>set('role',v)}><SelectTrigger><SelectValue/></SelectTrigger><SelectContent><SelectItem value="super_admin">Super Admin</SelectItem><SelectItem value="teknisi">Teknisi</SelectItem></SelectContent></Select></div><DialogFooter><Button type="button" variant="outline" onClick={()=>setOpen(false)}>Batal</Button><Button type="submit" disabled={busy}>Simpan</Button></DialogFooter></form></DialogContent></Dialog>
 <AlertDialog><AlertDialogTrigger asChild><Button size="icon-sm" variant="outline" title="Hapus"><Trash2 className="h-4 w-4 text-destructive"/></Button></AlertDialogTrigger><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Hapus pengguna?</AlertDialogTitle><AlertDialogDescription>Pengguna {row.username} akan dihapus.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>Batal</AlertDialogCancel><AlertDialogAction onClick={()=>act(`/api/users/${row.id}`,null,'DELETE')}>Hapus</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
 </div>);
}
