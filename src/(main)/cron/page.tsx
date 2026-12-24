"use client";
// @ts-nocheck
import { apiFetch } from '@/lib/client/api';
import * as React from 'react';
import CronClient from './CronClient';
export default function Page(){
  const [d,setD]=React.useState<any>(null); const [err,setErr]=React.useState('');
  React.useEffect(()=>{ apiFetch('/api/cron/data',{credentials:'same-origin'}).then(async r=>{ const j=await r.json().catch(()=>({})); if(r.status===401){window.location.replace('/login');return;} if(r.status===403){window.location.replace('/dashboard');return;} if(!j.success){setErr(j.message||'Gagal memuat data.');return;} setD(j); }).catch(()=>setErr('Tidak dapat menghubungi server.')); },[]);
  return (<div className="stagger space-y-6"><div><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Sistem</p><h1 className="text-xl font-semibold sm:text-2xl">Cron / Scheduler</h1><p className="text-sm text-muted-foreground">Scheduler aktif sejak {d?.state?.startedAt||'-'} — cek tiap 30 detik.</p></div>{err?<p className="text-sm text-destructive">{err}</p>:!d?<p className="text-sm text-muted-foreground">Memuat…</p>:<CronClient jobs={d.jobs||[]} syncJobs={d.syncJobs||null}/>}</div>);
}
