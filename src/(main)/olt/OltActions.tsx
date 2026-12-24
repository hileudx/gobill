"use client";
import { apiFetch } from '@/lib/client/api';
import * as React from 'react'; import { toast } from 'sonner';
import { Pencil, Trash2, ExternalLink } from 'lucide-react';
import { Button } from "@/components/ui/button"; import { Input } from "@/components/ui/input"; import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { refreshPage } from '@/lib/refresh';
export default function OltActions({row}:any){
  const [open,setOpen]=React.useState(false); const [busy,setBusy]=React.useState(false);
  const [f,setF]=React.useState({nama:row.nama_olt||'',lokasi:row.lokasi||'',url:row.url_remote||''});
  const set=(k:string,v:string)=>setF((s:any)=>({...s,[k]:v}));
  async function act(url:string,body:any,method='POST'){ setBusy(true); try{ const r=await apiFetch(url,{method,headers:{'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined}); const d=await r.json().catch(()=>({})); if(!r.ok||d.success===false){toast.error(d.message||'Gagal');return false;} toast.success(d.message||'OK'); refreshPage(); return true; }catch{toast.error('Gagal');return false;} finally{setBusy(false);} }
  function remote(){ if(!row.url_remote){ toast.error('URL remote belum diisi.'); return; } let u; try{ u=new URL(row.url_remote); }catch{ toast.error('URL remote tidak valid.'); return; } if(u.protocol!=='http:'&&u.protocol!=='https:'){ toast.error('URL remote harus http/https.'); return; } window.open(u.href,'_blank','noopener,noreferrer'); }
  return (<div className="flex items-center justify-end gap-1">
    <Button size="sm" variant="outline" onClick={remote} title="Remote OLT"><ExternalLink className="h-4 w-4"/>Remote</Button>
    <Dialog open={open} onOpenChange={setOpen}><DialogTrigger asChild><Button size="icon-sm" variant="outline" title="Ubah" aria-label={`Ubah OLT ${row.nama_olt}`}><Pencil className="h-4 w-4"/></Button></DialogTrigger>
    <DialogContent><DialogHeader><DialogTitle>Ubah OLT</DialogTitle><DialogDescription>{row.nama_olt}</DialogDescription></DialogHeader>
    <form onSubmit={async e=>{e.preventDefault(); if(await act('/api/olts',{...f,id:row.id})) setOpen(false);}} className="space-y-3">
      <div className="space-y-1.5"><Label>Nama OLT</Label><Input value={f.nama} onChange={e=>set('nama',e.target.value)} required/></div>
      <div className="space-y-1.5"><Label>Lokasi</Label><Input value={f.lokasi} onChange={e=>set('lokasi',e.target.value)}/></div>
      <div className="space-y-1.5"><Label>URL Remote</Label><Input value={f.url} onChange={e=>set('url',e.target.value)} placeholder="http://ip-router:port"/></div>
      <DialogFooter><Button type="button" variant="outline" onClick={()=>setOpen(false)}>Batal</Button><Button type="submit" disabled={busy}>Simpan</Button></DialogFooter></form></DialogContent></Dialog>
    <AlertDialog><AlertDialogTrigger asChild><Button size="icon-sm" variant="outline" title="Hapus" aria-label={`Hapus OLT ${row.nama_olt}`}><Trash2 className="h-4 w-4 text-destructive"/></Button></AlertDialogTrigger>
    <AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Hapus OLT?</AlertDialogTitle><AlertDialogDescription>OLT {row.nama_olt} akan dihapus permanen.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>Batal</AlertDialogCancel><AlertDialogAction variant="destructive" onClick={()=>act(`/api/olts/${row.id}`,null,'DELETE')}>Hapus</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
  </div>);
}
