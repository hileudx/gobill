'use client';
// @ts-nocheck
import * as React from 'react'; import { toast } from 'sonner'; import { useRouter } from 'next/navigation'; import Image from 'next/image';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"; import { Button } from "@/components/ui/button"; import { Input } from "@/components/ui/input"; import { Label } from "@/components/ui/label"; import { Loader2 } from 'lucide-react';
export default function ProfileForms({user,appName,appLogo,isAdmin}:any){
 const router=useRouter(); const [b,setB]=React.useState(false);
 const [pw,setPw]=React.useState({old_password:'',new_password:'',confirm_password:''});
 const [app,setApp]=React.useState({app_name:appName||''}); const [logo,setLogo]=React.useState<File|null>(null); const [removeLogo,setRemoveLogo]=React.useState(false);
 const setP=(k:string,v:string)=>setPw((s:any)=>({...s,[k]:v}));
 async function savePw(e:any){ e.preventDefault(); setB(true); try{ const r=await fetch('/api/profile/password',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(pw)}); const d=await r.json().catch(()=>({})); if(!r.ok||d.success===false){toast.error(d.message||'Gagal');return;} toast.success(d.message||'Password diganti'); setPw({old_password:'',new_password:'',confirm_password:''}); }catch{toast.error('Gagal')} finally{setB(false);} }
 async function saveApp(e:any){ e.preventDefault(); setB(true); try{ const fd=new FormData(); fd.append('app_name',app.app_name); if(logo) fd.append('logo',logo); if(removeLogo) fd.append('remove_logo','1'); const r=await fetch('/api/profile/appname',{method:'POST',body:fd}); const d=await r.json().catch(()=>({})); if(!r.ok||d.success===false){toast.error(d.message||'Gagal');return;} toast.success(d.message||'Pengaturan disimpan'); router.refresh(); }catch{toast.error('Gagal')} finally{setB(false);} }
 return (<div className="grid gap-6 lg:grid-cols-2">
 <Card><CardHeader><CardTitle>Ganti Password</CardTitle><CardDescription>{user.name} ({user.username})</CardDescription></CardHeader><CardContent><form onSubmit={savePw} className="space-y-3">
 <div className="space-y-1.5"><Label htmlFor="pf-old">Password Lama</Label><Input id="pf-old" type="password" value={pw.old_password} onChange={e=>setP('old_password',e.target.value)} required/></div>
 <div className="space-y-1.5"><Label htmlFor="pf-new">Password Baru</Label><Input id="pf-new" type="password" value={pw.new_password} onChange={e=>setP('new_password',e.target.value)} required minLength={6}/></div>
 <div className="space-y-1.5"><Label htmlFor="pf-conf">Konfirmasi Password Baru</Label><Input id="pf-conf" type="password" value={pw.confirm_password} onChange={e=>setP('confirm_password',e.target.value)} required/></div>
 <Button type="submit" disabled={b}>{b?<Loader2 className="animate-spin"/>:null}Ganti Password</Button></form></CardContent></Card>
 {isAdmin?<Card><CardHeader><CardTitle>Identitas Aplikasi</CardTitle><CardDescription>Nama & logo yang tampil di sidebar dan login.</CardDescription></CardHeader><CardContent><form onSubmit={saveApp} className="space-y-3">
 {appLogo?<div className="flex items-center gap-3">{/* eslint-disable-next-line @next/next/no-img-element */}<img src={appLogo} alt="Logo" className="h-12 w-12 rounded-md border object-contain"/>{removeLogo?'Logo akan dihapus.':<Button type="button" size="sm" variant="outline" onClick={()=>setRemoveLogo(true)}>Hapus Logo</Button>}{removeLogo?<Button type="button" size="sm" variant="ghost" onClick={()=>setRemoveLogo(false)}>Urungkan</Button>:null}</div>:null}
 <div className="space-y-1.5"><Label htmlFor="pf-appname">Nama Aplikasi</Label><Input id="pf-appname" value={app.app_name} onChange={e=>setApp({app_name:e.target.value})} maxLength={40}/></div>
 <div className="space-y-1.5"><Label htmlFor="pf-logo">Logo (png/jpg/gif/webp/svg, maks 2MB)</Label><Input id="pf-logo" type="file" accept="image/png,image/jpeg,image/gif,image/webp,image/svg+xml" onChange={e=>setLogo(e.target.files?.[0]||null)}/></div>
 <Button type="submit" disabled={b}>{b?<Loader2 className="animate-spin"/>:null}Simpan Identitas</Button></form></CardContent></Card>:null}
 </div>);
}
