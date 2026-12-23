"use client";
// @ts-nocheck
import { apiFetch } from '@/lib/client/api';
import * as React from 'react';
import WaSettingsForm from './WaSettingsForm';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { labelPesanGateway } from '@/lib/client/labels';
export default function Page(){
  const [d,setD]=React.useState<any>(null); const [err,setErr]=React.useState('');
  React.useEffect(()=>{ apiFetch('/api/wa/settings/data',{credentials:'same-origin'}).then(async r=>{ const j=await r.json().catch(()=>({})); if(r.status===401){window.location.replace('/login');return;} if(r.status===403){window.location.replace('/dashboard');return;} if(!j.success){setErr(j.message||'Gagal memuat data.');return;} setD(j); }).catch(()=>setErr('Tidak dapat menghubungi server.')); },[]);
  const gateway=d?.gatewayStatus||{};
  return (<div className="stagger space-y-6"><div><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">WhatsApp</p><h1 className="text-xl font-semibold sm:text-2xl">Pengaturan WA</h1><p className="text-sm text-muted-foreground">Gateway GOWA eksternal (full).</p></div>
  {err?<p className="text-sm text-destructive">{err}</p>:null}
  <Card><CardHeader><CardTitle>Status Gateway</CardTitle><CardDescription>Mode: GOWA</CardDescription></CardHeader><CardContent><div className="flex flex-wrap items-center gap-2">{gateway.ok?<Badge>Terhubung</Badge>:<Badge variant="destructive">Belum terhubung</Badge>}<span className="text-sm text-muted-foreground">{labelPesanGateway(gateway.message)}</span><Badge variant="outline">{d?.pending||0} antrean menunggu</Badge></div></CardContent></Card>
  {d?<WaSettingsForm cfg={d.cfg}/>:<p className="text-sm text-muted-foreground">Memuat…</p>}</div>);
}
