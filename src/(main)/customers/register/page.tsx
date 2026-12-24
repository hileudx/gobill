"use client";
// @ts-nocheck
import { apiFetch } from '@/lib/client/api';
import * as React from 'react';
import RegisterForm from './RegisterForm';
import { useSearchParams } from '@/lib/router';
function Inner(){
  const sp = useSearchParams()[0];
  // Prefill dari halaman PPPoE Belum Terdaftar: ?pppoe=<username>&router_id=<id>.
  // Hanya username + router asal; password tidak pernah diisi dari query.
  const prefillPppoe=(sp?.get('pppoe')||'').slice(0,64);
  const prefillRouterId=sp?.get('router_id')||'';
  const [d,setD]=React.useState<any>(null); const [err,setErr]=React.useState('');
  React.useEffect(()=>{ apiFetch('/api/register/data',{credentials:'same-origin'}).then(async r=>{ const j=await r.json().catch(()=>({})); if(r.status===401){window.location.replace('/login');return;} if(r.status===403){window.location.replace('/dashboard');return;} if(!j.success){setErr(j.message||'Gagal memuat data.');return;} setD(j); }).catch(()=>setErr('Tidak dapat menghubungi server.')); },[]);
  return (<div className="stagger space-y-6"><div><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Pelanggan</p><h1 className="text-xl font-semibold sm:text-2xl">Register Pelanggan</h1><p className="text-sm text-muted-foreground">Tambah pelanggan baru — username PPPoE kosong = dibuat otomatis.</p></div>{err?<p className="text-sm text-destructive">{err}</p>:!d?<p className="text-sm text-muted-foreground">Memuat…</p>:<RegisterForm packages={d.packages||[]} routers={d.routers||[]} prefillPppoe={prefillPppoe} prefillRouterId={prefillRouterId}/>}</div>);
}
export default function Page(){ return <React.Suspense fallback={<p className="text-sm text-muted-foreground">Memuat…</p>}><Inner/></React.Suspense>; }
