"use client";
// @ts-nocheck
import { apiFetch } from '@/lib/client/api';
import * as React from 'react'; import { toast } from 'sonner'; import { useRouter } from '@/lib/router';
import { Pencil, Trash2 } from 'lucide-react';
import { Button } from "@/components/ui/button"; import { Input } from "@/components/ui/input"; import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { refreshPage } from '@/lib/refresh';
export default function TopologiActions({row}:any){
 const router = useRouter(); const [open,setOpen]=React.useState(false); const [busy,setBusy]=React.useState(false);
 const [f,setF]=React.useState({nama_odp:row.nama_odp||'',koordinat:row.koordinat||''});
 async function act(body:any){ setBusy(true); try{ const r=await apiFetch('/api/topologi',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}); const d=await r.json().catch(()=>({})); if(!r.ok||d.success===false){toast.error(d.message||'Gagal');return false;} toast.success(d.message||'OK'); refreshPage(); return true; }catch{toast.error('Gagal');return false;} finally{setBusy(false);} }
 return (<div className="flex gap-1">
 <Dialog open={open} onOpenChange={setOpen}><DialogTrigger asChild><Button size="icon-sm" variant="outline" title="Ubah" aria-label={`Ubah ODP ${row.nama_odp}`}><Pencil className="h-4 w-4"/></Button></DialogTrigger><DialogContent><DialogHeader><DialogTitle>Ubah ODP</DialogTitle></DialogHeader><form onSubmit={async e=>{e.preventDefault(); if(await act({action:'edit',id:row.id,...f})) setOpen(false);}} className="space-y-3"><div className="space-y-1.5"><Label>Nama ODP</Label><Input value={f.nama_odp} onChange={e=>setF({...f,nama_odp:e.target.value})} required/></div><div className="space-y-1.5"><Label>Koordinat</Label><Input value={f.koordinat} onChange={e=>setF({...f,koordinat:e.target.value})} placeholder="-7.123, 110.456"/></div><DialogFooter><Button type="button" variant="outline" onClick={()=>setOpen(false)}>Batal</Button><Button type="submit" disabled={busy}>Simpan</Button></DialogFooter></form></DialogContent></Dialog>
 <AlertDialog><AlertDialogTrigger asChild><Button size="icon-sm" variant="outline" title="Hapus" aria-label={`Hapus ODP ${row.nama_odp}`}><Trash2 className="h-4 w-4 text-destructive"/></Button></AlertDialogTrigger><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Hapus ODP?</AlertDialogTitle><AlertDialogDescription>ODP {row.nama_odp} akan dihapus.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>Batal</AlertDialogCancel><AlertDialogAction variant="destructive" onClick={()=>act({action:'delete',id:row.id})}>Hapus</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
 </div>);
}
