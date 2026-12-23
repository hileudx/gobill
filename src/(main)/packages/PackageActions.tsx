"use client";
// @ts-nocheck
import { apiFetch } from '@/lib/client/api';
import * as React from 'react'; import { toast } from 'sonner'; import { useRouter } from '@/lib/router';
import { Pencil, Trash2 } from 'lucide-react';
import { Button } from "@/components/ui/button"; import { Input } from "@/components/ui/input"; import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { refreshPage } from '@/lib/refresh';
export default function PackageActions({row,profiles,hotspotProfiles}:any){
 const router = useRouter(); const [open,setOpen]=React.useState(false); const [busy,setBusy]=React.useState(false);
 const [f,setF]=React.useState({name:row.nama_paket||'',price:String(row.harga||0),mikrotik_profile:row.profile_mikrotik||'default',tipe:row.tipe==='hotspot'?'hotspot':'pppoe',durasi:row.durasi||''});
 const set=(k:string,v:string)=>setF((s:any)=>{
   const next={...s,[k]:v};
   if(k==='tipe'){ next.mikrotik_profile='default'; if(v!=='hotspot') next.durasi=''; }
   return next;
 });
 const isHotspot = f.tipe==='hotspot';
 const profileList = isHotspot ? (hotspotProfiles||[]) : (profiles||[]);
 async function act(url:string,body:any,method='POST'){ setBusy(true); try{ const r=await apiFetch(url,{method,headers:{'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined}); const d=await r.json().catch(()=>({})); if(!r.ok||d.success===false){toast.error(d.message||'Gagal');return false;} toast.success(d.message||'OK'); refreshPage(); return true; }catch{toast.error('Gagal');return false;} finally{setBusy(false);} }
 return (<div className="flex items-center justify-end gap-1">
 <Dialog open={open} onOpenChange={setOpen}><DialogTrigger asChild><Button size="icon-sm" variant="outline" title="Ubah" aria-label={`Ubah paket ${row.nama_paket}`}><Pencil className="h-4 w-4"/></Button></DialogTrigger>
 <DialogContent><DialogHeader><DialogTitle>Ubah Paket</DialogTitle><DialogDescription>{row.nama_paket}</DialogDescription></DialogHeader>
 <form onSubmit={async e=>{e.preventDefault(); if(await act('/api/packages',{...f,id:row.id})) setOpen(false);}} className="space-y-3">
 <div className="space-y-1.5"><Label>Nama Paket</Label><Input value={f.name} onChange={e=>set('name',e.target.value)} required/></div>
 <div className="space-y-1.5"><Label>Harga (Rp)</Label><Input type="number" min="0" value={f.price} onChange={e=>set('price',e.target.value)} required/></div>
 <div className="space-y-1.5"><Label>Tipe Paket</Label><Select value={f.tipe} onValueChange={v=>set('tipe',v)}><SelectTrigger aria-label="Tipe paket"><SelectValue/></SelectTrigger><SelectContent><SelectItem value="pppoe">PPPoE (pelanggan bulanan)</SelectItem><SelectItem value="hotspot">Hotspot (voucher)</SelectItem></SelectContent></Select></div>
 <div className="space-y-1.5"><Label>{isHotspot?'Profile Hotspot (User Profile)':'Profile MikroTik (PPP)'}</Label>{profileList?.length?<Select value={f.mikrotik_profile} onValueChange={v=>set('mikrotik_profile',v)}><SelectTrigger aria-label={isHotspot?'Profile hotspot (user profile)':'Profile MikroTik (PPP)'}><SelectValue/></SelectTrigger><SelectContent>{profileList.map((p:string)=><SelectItem key={p} value={p}>{p}</SelectItem>)}</SelectContent></Select>:<Input aria-label={isHotspot?'Profile hotspot (user profile)':'Profile MikroTik (PPP)'} value={f.mikrotik_profile} onChange={e=>set('mikrotik_profile',e.target.value)}/>}</div>
 {isHotspot?<div className="space-y-1.5"><Label>Durasi / Limit Uptime</Label><Input value={f.durasi} onChange={e=>set('durasi',e.target.value)} placeholder="12h, 1d, 30d"/><p className="text-xs text-muted-foreground">Format MikroTik: w=minggu, d=hari, h=jam, m=menit. Kosongkan untuk mengikuti profile.</p></div>:null}
 <DialogFooter><Button type="button" variant="outline" onClick={()=>setOpen(false)}>Batal</Button><Button type="submit" disabled={busy}>Simpan</Button></DialogFooter></form></DialogContent></Dialog>
 <AlertDialog><AlertDialogTrigger asChild><Button size="icon-sm" variant="outline" title="Hapus" aria-label={`Hapus paket ${row.nama_paket}`}><Trash2 className="h-4 w-4 text-destructive"/></Button></AlertDialogTrigger>
 <AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Hapus paket?</AlertDialogTitle><AlertDialogDescription>Paket {row.nama_paket} akan dihapus permanen.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>Batal</AlertDialogCancel><AlertDialogAction variant="destructive" onClick={()=>act(`/api/packages/${row.id}`,null,'DELETE')}>Hapus</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
 </div>);
}
