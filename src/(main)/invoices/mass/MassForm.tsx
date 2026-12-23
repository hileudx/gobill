"use client";
// @ts-nocheck
import { apiFetch } from '@/lib/client/api';
import * as React from 'react'; import { toast } from 'sonner'; import { useRouter } from '@/lib/router';
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"; import { Button } from "@/components/ui/button"; import { Input } from "@/components/ui/input"; import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"; import { Switch } from "@/components/ui/switch"; import { Loader2 } from 'lucide-react';
import { refreshPage } from '@/lib/refresh';
import { formatTanggal } from '@/lib/client/format';
export default function MassForm({periode,batas,scope,opts,tglDefault,waOn,count}:any){
 const router = useRouter(); const [b,setB]=React.useState(false); const [due,setDue]=React.useState(false);
 const [f,setF]=React.useState({periode,batas_bayar:batas,scope,wa:waOn?1:0}); const [tgl,setTgl]=React.useState(String(tglDefault));
 async function submit(e:any){ e.preventDefault(); if(!count) return; setB(true); try{ const r=await apiFetch('/api/inv_mass_generate',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(f)}); const d=await r.json().catch(()=>({})); if(!r.ok||d.success===false){toast.error(d.message||'Gagal');return;} toast.success(d.message||'OK'); refreshPage(); }catch{toast.error('Gagal')} finally{setB(false);} }
 async function saveDue(){ setDue(true); try{ const r=await apiFetch('/api/inv_mass_default_due',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({batas_tgl:Number(tgl),periode:f.periode})}); const d=await r.json().catch(()=>({})); if(!r.ok||d.success===false){toast.error(d.message||'Gagal');return;} toast.success(d.message||'OK'); refreshPage(); }catch{toast.error('Gagal')} finally{setDue(false);} }
 return (<div className="space-y-4">
 <Card><CardHeader><CardTitle>Buat tagihan ({count} pelanggan)</CardTitle></CardHeader><CardContent><form onSubmit={submit} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
 <div className="space-y-1.5"><Label>Periode</Label><Select value={f.periode} onValueChange={v=>setF((s:any)=>({...s,periode:v}))}><SelectTrigger><SelectValue/></SelectTrigger><SelectContent>{opts.map((o:string)=><SelectItem key={o} value={o}>{o}</SelectItem>)}</SelectContent></Select></div>
 <div className="space-y-1.5"><Label htmlFor="m-batas">Jatuh Tempo</Label><Input id="m-batas" type="date" value={f.batas_bayar} onChange={e=>setF((s:any)=>({...s,batas_bayar:e.target.value}))} required/>{f.batas_bayar?<p className="text-xs text-muted-foreground">Jatuh tempo: {formatTanggal(f.batas_bayar)}</p>:null}</div>
 <div className="space-y-1.5"><Label>Scope Pelanggan</Label><Select value={f.scope} onValueChange={v=>setF((s:any)=>({...s,scope:v}))}><SelectTrigger><SelectValue/></SelectTrigger><SelectContent><SelectItem value="aktif">Aktif saja</SelectItem><SelectItem value="isolir">Isolir saja</SelectItem><SelectItem value="semua">Aktif + Isolir</SelectItem></SelectContent></Select></div>
 <div className="space-y-1.5"><Label>Kirim WA Tagihan</Label><div className="flex h-9 items-center gap-2"><Switch checked={f.wa===1} disabled={!waOn} onCheckedChange={v=>setF((s:any)=>({...s,wa:v?1:0}))}/><span className="text-sm text-muted-foreground">{waOn?'Antrekan WA':'WA nonaktif'}</span></div></div>
 <div><Button type="submit" disabled={b||!count}>{b?<Loader2 className="animate-spin"/>:null}Buat {count} Tagihan</Button>{!count?<p className="mt-1 text-xs text-muted-foreground">Tidak ada pelanggan yang perlu dibuatkan tagihan pada pratinjau ini.</p>:null}</div>
 </form></CardContent></Card>
 <Card><CardHeader><CardTitle>Tanggal Jatuh Tempo Default</CardTitle></CardHeader><CardContent><div className="flex flex-wrap items-end gap-3"><div className="space-y-1.5"><Label htmlFor="m-tgl">Setiap tanggal</Label><Input id="m-tgl" type="number" min="1" max="28" className="w-28" value={tgl} onChange={e=>setTgl(e.target.value)}/></div><Button type="button" variant="outline" disabled={due} onClick={saveDue}>Simpan Default</Button></div></CardContent></Card>
 </div>);
}
