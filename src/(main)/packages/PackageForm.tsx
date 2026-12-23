"use client";
// @ts-nocheck
import { apiFetch } from '@/lib/client/api';
import * as React from 'react'; import { toast } from 'sonner'; import { useRouter } from '@/lib/router';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"; import { Button } from "@/components/ui/button"; import { Input } from "@/components/ui/input"; import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"; import { Loader2 } from 'lucide-react';
import { refreshPage } from '@/lib/refresh';
export default function PackageForm({profiles, hotspotProfiles}:any){
 const router = useRouter(); const [b,setB]=React.useState(false);
 const [f,setF]=React.useState({name:'',price:'',mikrotik_profile:'default',tipe:'pppoe',durasi:''});
 const set=(k:string,v:string)=>setF((s:any)=>{
   const next={...s,[k]:v};
   if(k==='tipe'){ next.mikrotik_profile='default'; if(v!=='hotspot') next.durasi=''; }
   return next;
 });
 const isHotspot = f.tipe==='hotspot';
 const profileList = isHotspot ? (hotspotProfiles||[]) : (profiles||[]);
 async function submit(e:any){ e.preventDefault(); setB(true); try{ const r=await apiFetch('/api/packages',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(f)}); const d=await r.json().catch(()=>({})); if(!r.ok||d.success===false){toast.error(d.message||'Gagal');return;} toast.success(d.message||'Paket disimpan'); setF({name:'',price:'',mikrotik_profile:'default',tipe:'pppoe',durasi:''}); refreshPage(); }catch{toast.error('Gagal')} finally{setB(false);} }
 return (<Card><CardHeader><CardTitle>Tambah Paket</CardTitle><CardDescription>Paket hotspot dipakai untuk generate voucher di menu Voucher Hotspot.</CardDescription></CardHeader><CardContent><form onSubmit={submit} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
 <div className="space-y-1.5"><Label htmlFor="p-name">Nama Paket</Label><Input id="p-name" value={f.name} onChange={e=>set('name',e.target.value)} required placeholder="Paket 10 Mbps / Hotspot 12 Jam"/></div>
 <div className="space-y-1.5"><Label htmlFor="p-price">Harga (Rp)</Label><Input id="p-price" type="number" min="0" value={f.price} onChange={e=>set('price',e.target.value)} required/></div>
 <div className="space-y-1.5"><Label>Tipe Paket</Label><Select value={f.tipe} onValueChange={v=>set('tipe',v)}><SelectTrigger><SelectValue/></SelectTrigger><SelectContent><SelectItem value="pppoe">PPPoE (pelanggan bulanan)</SelectItem><SelectItem value="hotspot">Hotspot (voucher)</SelectItem></SelectContent></Select></div>
 <div className="space-y-1.5"><Label>{isHotspot?'Profile Hotspot (User Profile)':'Profile MikroTik (PPP)'}</Label>{profileList?.length?<Select value={f.mikrotik_profile} onValueChange={v=>set('mikrotik_profile',v)}><SelectTrigger><SelectValue/></SelectTrigger><SelectContent>{profileList.map((p:string)=><SelectItem key={p} value={p}>{p}</SelectItem>)}</SelectContent></Select>:<Input value={f.mikrotik_profile} onChange={e=>set('mikrotik_profile',e.target.value)} placeholder="default"/>}{isHotspot?<p className="text-xs text-muted-foreground">Profile user hotspot di MikroTik (/ip hotspot user profile).</p>:null}</div>
 {isHotspot?<div className="space-y-1.5"><Label htmlFor="p-durasi">Durasi / Limit Uptime</Label><Input id="p-durasi" value={f.durasi} onChange={e=>set('durasi',e.target.value)} placeholder="12h, 1d, 30d"/><p className="text-xs text-muted-foreground">Format MikroTik: w=minggu, d=hari, h=jam, m=menit. Kosongkan untuk mengikuti profile.</p></div>:null}
 <div><Button type="submit" disabled={b}>{b?<Loader2 className="animate-spin"/>:null}Tambah Paket</Button></div>
 </form></CardContent></Card>);
}
