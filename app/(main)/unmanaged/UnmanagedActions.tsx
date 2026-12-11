'use client';
// @ts-nocheck
import * as React from 'react'; import { toast } from 'sonner'; import { useRouter } from 'next/navigation'; import Link from 'next/link';
import { UserPlus, MonitorSmartphone } from 'lucide-react';
import { Button } from "@/components/ui/button"; import { Input } from "@/components/ui/input"; import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
export default function UnmanagedActions({row,routers,packages}:any){
 const router=useRouter(); const [open,setOpen]=React.useState(false); const [busy,setBusy]=React.useState(false);
 const [f,setF]=React.useState({name:'',address:'',phone:'',pppoe_username:row.username||'',router_id:String(row.router_id||''),package_id:packages[0]?String(packages[0].id):''});
 const set=(k:string,v:string)=>setF((s:any)=>({...s,[k]:v}));
 async function register(e:any){ e.preventDefault(); setBusy(true); try{ const r=await fetch('/api/customers',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(f)}); const d=await r.json().catch(()=>({})); if(!r.ok||d.success===false){toast.error(d.message||'Gagal');return;} toast.success(d.message||'Pelanggan dibuat'); setOpen(false); router.refresh(); }catch{toast.error('Gagal')} finally{setBusy(false);} }
 async function remote(){ try{ const r=await fetch('/api/remote_customer',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:row.username,router_id:row.router_id})}); const d=await r.json().catch(()=>({})); if(!r.ok||d.success===false){toast.error(d.message||'Gagal remote');return;} toast.success(d.message); if(d.url) window.open(d.url,'_blank'); }catch{toast.error('Gagal')} }
 return (<div className="flex items-center justify-end gap-1">
 <Dialog open={open} onOpenChange={setOpen}><DialogTrigger asChild><Button size="sm" variant="outline"><UserPlus className="h-4 w-4"/>Daftarkan</Button></DialogTrigger>
 <DialogContent><DialogHeader><DialogTitle>Daftarkan Pelanggan</DialogTitle><DialogDescription>PPPoE: {row.username} • {row.router_name} • IP {row.ip}</DialogDescription></DialogHeader>
 <form onSubmit={register} className="space-y-3">
 <div className="space-y-1.5"><Label>Nama Pelanggan *</Label><Input value={f.name} onChange={e=>set('name',e.target.value)} required/></div>
 <div className="grid gap-3 sm:grid-cols-2"><div className="space-y-1.5"><Label>Alamat</Label><Input value={f.address} onChange={e=>set('address',e.target.value)}/></div><div className="space-y-1.5"><Label>WhatsApp</Label><Input value={f.phone} onChange={e=>set('phone',e.target.value)}/></div></div>
 <div className="grid gap-3 sm:grid-cols-2"><div className="space-y-1.5"><Label>Router</Label><select className="flex h-9 w-full rounded-md border bg-transparent px-3 text-sm" value={f.router_id} onChange={e=>set('router_id',e.target.value)}>{routers.map((r:any)=><option key={r.id} value={String(r.id)}>{r.lokasi_site||r.ip_address}</option>)}</select></div><div className="space-y-1.5"><Label>Paket</Label><select className="flex h-9 w-full rounded-md border bg-transparent px-3 text-sm" value={f.package_id} onChange={e=>set('package_id',e.target.value)}>{packages.map((p:any)=><option key={p.id} value={String(p.id)}>{p.nama_paket}</option>)}</select></div></div>
 <DialogFooter><Button type="button" variant="outline" onClick={()=>setOpen(false)}>Batal</Button><Button type="submit" disabled={busy}>Simpan Pelanggan</Button></DialogFooter></form></DialogContent></Dialog>
 <Button size="sm" variant="outline" title="Remote modem" onClick={remote}><MonitorSmartphone className="h-4 w-4"/></Button>
 </div>);
}
