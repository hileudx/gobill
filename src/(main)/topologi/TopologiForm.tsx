"use client";
// @ts-nocheck
import { apiFetch } from '@/lib/client/api';
import * as React from 'react'; import { toast } from 'sonner'; import { useRouter } from '@/lib/router';
import { Button } from "@/components/ui/button"; import { Input } from "@/components/ui/input"; import { Label } from "@/components/ui/label"; import { Loader2 } from 'lucide-react';
import { refreshPage } from '@/lib/refresh';
export default function TopologiForm({onSuccess,onCancel}:any){
 const router = useRouter(); const [b,setB]=React.useState(false); const [f,setF]=React.useState({nama_odp:'',koordinat:''});
 async function submit(e:any){ e.preventDefault(); setB(true); try{ const r=await apiFetch('/api/topologi',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(f)}); const d=await r.json().catch(()=>({})); if(!r.ok||d.success===false){toast.error(d.message||'Gagal');return;} toast.success(d.message||'ODP disimpan'); setF({nama_odp:'',koordinat:''}); onSuccess?.(); refreshPage(); }catch{toast.error('Gagal')} finally{setB(false);} }
 return (<form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
 <div className="space-y-1.5"><Label htmlFor="odp-nama">Nama ODP</Label><Input id="odp-nama" value={f.nama_odp} onChange={e=>setF({...f,nama_odp:e.target.value})} required placeholder="ODP-A1"/></div>
 <div className="space-y-1.5"><Label htmlFor="odp-koor">Koordinat (lat, lng)</Label><Input id="odp-koor" value={f.koordinat} onChange={e=>setF({...f,koordinat:e.target.value})} placeholder="-7.123, 110.456"/></div>
 <div className="flex gap-2 sm:col-span-2"><Button type="submit" disabled={b}>{b?<Loader2 className="animate-spin"/>:null}Tambah ODP</Button>{onCancel?<Button type="button" variant="outline" disabled={b} onClick={onCancel}>Batal</Button>:null}</div>
 </form>);
}
