"use client";
// @ts-nocheck
import { apiFetch } from '@/lib/client/api';
import * as React from 'react';
import WaTemplatesForm from './WaTemplatesForm';
export default function Page(){
  const [d,setD]=React.useState<any>(null); const [err,setErr]=React.useState('');
  React.useEffect(()=>{ apiFetch('/api/wa/templates/data',{credentials:'same-origin'}).then(async r=>{ const j=await r.json().catch(()=>({})); if(r.status===401){window.location.replace('/login');return;} if(r.status===403){window.location.replace('/dashboard');return;} if(!j.success){setErr(j.message||'Gagal memuat data.');return;} setD(j); }).catch(()=>setErr('Tidak dapat menghubungi server.')); },[]);
  const cfg=d?{tpl_tagihan:d.cfg?.wa_tpl_tagihan||'',tpl_kwitansi:d.cfg?.wa_tpl_kwitansi||'',tpl_aktivasi:d.cfg?.wa_tpl_aktivasi||'',tpl_reminder:d.cfg?.wa_tpl_reminder||'',salam:d.cfg?.wa_salam_list||''}:null;
  return (<div className="stagger space-y-6"><div><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">WhatsApp</p><h1 className="text-xl font-semibold sm:text-2xl">Template Pesan WA</h1><p className="text-sm text-muted-foreground">Placeholder: {"{nama}"}, {"{periode}"}, {"{nominal}"}, {"{nomor}"}, {"{jatuh_tempo}"}, {"{tanggal_lunas}"}, {"{admin}"}, {"{ppp}"}.</p></div>{err?<p className="text-sm text-destructive">{err}</p>:!cfg?<p className="text-sm text-muted-foreground">Memuat…</p>:<WaTemplatesForm cfg={cfg}/>}</div>);
}
