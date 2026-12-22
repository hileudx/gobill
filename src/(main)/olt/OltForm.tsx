"use client";
// @ts-nocheck
import { apiFetch } from '@/lib/client/api';
import * as React from 'react'; import { toast } from 'sonner';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button'; import { Input } from '@/components/ui/input'; import { Label } from '@/components/ui/label';
import { Loader2 } from 'lucide-react';
import { refreshPage } from '@/lib/refresh';
export default function OltForm(){
  const [b,setB]=React.useState(false);
  const [f,setF]=React.useState({nama:'',lokasi:'',url:''});
  const set=(k:string,v:string)=>setF((s:any)=>({...s,[k]:v}));
  async function submit(e:any){ e.preventDefault(); setB(true); try{ const r=await apiFetch('/api/olts',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(f)}); const d=await r.json().catch(()=>({})); if(!r.ok||d.success===false){toast.error(d.message||'Gagal');return;} toast.success(d.message||'OLT disimpan'); setF({nama:'',lokasi:'',url:''}); refreshPage(); }catch{toast.error('Gagal')} finally{setB(false);} }
  return (<Card><CardHeader><CardTitle>Tambah OLT</CardTitle></CardHeader><CardContent><form onSubmit={submit} className="grid gap-3 sm:grid-cols-4">
    <div className="space-y-1.5"><Label htmlFor="o-nama">Nama OLT</Label><Input id="o-nama" value={f.nama} onChange={e=>set('nama',e.target.value)} required placeholder="OLT Site A"/></div>
    <div className="space-y-1.5"><Label htmlFor="o-lokasi">Lokasi</Label><Input id="o-lokasi" value={f.lokasi} onChange={e=>set('lokasi',e.target.value)} placeholder="RT 02 / Kelurahan"/></div>
    <div className="space-y-1.5 sm:col-span-2"><Label htmlFor="o-url">URL Remote</Label><Input id="o-url" value={f.url} onChange={e=>set('url',e.target.value)} placeholder="http://192.168.8.50:8080"/></div>
    <div className="sm:col-span-4"><Button type="submit" disabled={b}>{b?<Loader2 className="animate-spin"/>:null}Tambah OLT</Button></div>
  </form></CardContent></Card>);
}
