'use client';
// @ts-nocheck
import * as React from 'react'; import { toast } from 'sonner'; import { useRouter } from 'next/navigation';
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"; import { Button } from "@/components/ui/button"; import { Input } from "@/components/ui/input"; import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"; import { Loader2 } from 'lucide-react';
export default function UserForm(_:any){
 const router=useRouter(); const [b,setB]=React.useState(false); const [f,setF]=React.useState({name:'',username:'',password:'',role:'teknisi'});
 const set=(k:string,v:string)=>setF((s:any)=>({...s,[k]:v}));
 async function submit(e:any){ e.preventDefault(); setB(true); try{ const r=await fetch('/api/users',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(f)}); const d=await r.json().catch(()=>({})); if(!r.ok||d.success===false){toast.error(d.message||'Gagal');return;} toast.success(d.message||'Pengguna disimpan'); setF({name:'',username:'',password:'',role:'teknisi'}); router.refresh(); }catch{toast.error('Gagal')} finally{setB(false);} }
 return (<Card><CardHeader><CardTitle>Tambah Pengguna</CardTitle></CardHeader><CardContent><form onSubmit={submit} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
 <div className="space-y-1.5"><Label htmlFor="u-name">Nama</Label><Input id="u-name" value={f.name} onChange={e=>set('name',e.target.value)} required/></div>
 <div className="space-y-1.5"><Label htmlFor="u-user">Username</Label><Input id="u-user" value={f.username} onChange={e=>set('username',e.target.value)} required/></div>
 <div className="space-y-1.5"><Label htmlFor="u-pass">Password</Label><Input id="u-pass" type="password" value={f.password} onChange={e=>set('password',e.target.value)} required minLength={6}/></div>
 <div className="space-y-1.5"><Label>Role</Label><Select value={f.role} onValueChange={v=>set('role',v)}><SelectTrigger><SelectValue/></SelectTrigger><SelectContent><SelectItem value="super_admin">Super Admin</SelectItem><SelectItem value="teknisi">Teknisi</SelectItem></SelectContent></Select></div>
 <div><Button type="submit" disabled={b}>{b?<Loader2 className="animate-spin"/>:null}Tambah Pengguna</Button></div>
 </form></CardContent></Card>);
}
