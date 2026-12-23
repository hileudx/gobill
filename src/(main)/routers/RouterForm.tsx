"use client";
// @ts-nocheck
import { apiFetch } from '@/lib/client/api';
import * as React from 'react'; import { toast } from 'sonner'; import { useRouter } from '@/lib/router';
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"; import { Button } from "@/components/ui/button"; import { Input } from "@/components/ui/input"; import { Label } from "@/components/ui/label"; import { Loader2 } from 'lucide-react';
import { refreshPage } from '@/lib/refresh';
export default function RouterForm(){
 const router = useRouter(); const [b,setB]=React.useState(false); const [f,setF]=React.useState({name:'',ip:'',username:'',password:'',port:'8728',remote_port:'18080'});
 const set=(k:string,v:string)=>setF((s:any)=>({...s,[k]:v}));
 async function submit(e:any){ e.preventDefault(); setB(true); try{ const r=await apiFetch('/api/routers',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(f)}); const d=await r.json().catch(()=>({})); if(!r.ok||d.success===false){toast.error(d.message||'Gagal');return;} toast.success(d.message||'Router disimpan'); setF({name:'',ip:'',username:'',password:'',port:'8728',remote_port:'18080'}); refreshPage(); }catch{toast.error('Gagal')} finally{setB(false);} }
 return (<Card><CardHeader><CardTitle>Tambah Router</CardTitle></CardHeader><CardContent><form onSubmit={submit} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
 <div className="space-y-1.5"><Label htmlFor="r-name">Lokasi / Site</Label><Input id="r-name" value={f.name} onChange={e=>set('name',e.target.value)} required placeholder="Router Utama"/></div>
 <div className="space-y-1.5"><Label htmlFor="r-ip">IP Address</Label><Input id="r-ip" value={f.ip} onChange={e=>set('ip',e.target.value)} required placeholder="192.168.88.1"/></div>
 <div className="space-y-1.5"><Label htmlFor="r-user">Username API</Label><Input id="r-user" value={f.username} onChange={e=>set('username',e.target.value)} required/></div>
 <div className="space-y-1.5"><Label htmlFor="r-pass">Password API</Label><Input id="r-pass" type="password" value={f.password} onChange={e=>set('password',e.target.value)} required/></div>
 <div className="space-y-1.5"><Label htmlFor="r-port">Port API</Label><Input id="r-port" type="number" value={f.port} onChange={e=>set('port',e.target.value)}/></div>
 <div className="space-y-1.5"><Label htmlFor="r-rport">Port Remote Pelanggan</Label><Input id="r-rport" type="number" min="1024" max="65535" value={f.remote_port} onChange={e=>set('remote_port',e.target.value)}/></div>
 <div><Button type="submit" disabled={b}>{b?<Loader2 className="animate-spin"/>:null}Tambah Router</Button></div>
 </form></CardContent></Card>);
}
