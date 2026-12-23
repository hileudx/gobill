"use client";
// @ts-nocheck
import { apiFetch } from '@/lib/client/api';
import * as React from 'react';
import { useSearchParams } from '@/lib/router';
import { rupiah, formatTanggal } from '@/lib/client/format';
import ReminderForm from './ReminderForm';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
function Inner(){
  const sp = useSearchParams()[0]; const hari=sp?.get('hari')||''; const periode=sp?.get('periode')||'';
  const [d,setD]=React.useState<any>(null); const [err,setErr]=React.useState('');
  const key=hari+'|'+periode;
  React.useEffect(()=>{ const qs=new URLSearchParams(); if(hari)qs.set('hari',hari); if(periode)qs.set('periode',periode);
    apiFetch('/api/reminder/data?'+qs.toString(),{credentials:'same-origin'}).then(async r=>{ const j=await r.json().catch(()=>({})); if(r.status===401){window.location.replace('/login');return;} if(r.status===403){window.location.replace('/dashboard');return;} if(!j.success){setErr(j.message||'Gagal memuat data.');return;} setD(j); }).catch(()=>setErr('Tidak dapat menghubungi server.')); },[key]);
  const rows=d?.rows||[];
  return (<div className="stagger space-y-6"><div><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">WhatsApp</p><h1 className="text-xl font-semibold sm:text-2xl">Reminder WA</h1><p className="text-sm text-muted-foreground">Jatuh tempo {d?.hariTanggal?formatTanggal(d.hariTanggal):'…'} (H-{d?.hari??hari}) — {rows.length} tagihan{d?.periode?', periode '+d.periode:''}.</p></div>
  {err?<p className="text-sm text-destructive">{err}</p>:null}
  {d&&!d.waOn?<Alert variant="destructive"><AlertTitle>Gateway WhatsApp nonaktif</AlertTitle><AlertDescription>Pesan tetap masuk antrean dan terkirim setelah WA diaktifkan.</AlertDescription></Alert>:null}
  {d?<ReminderForm hari={d.hari} periode={d.periode} periodes={d.periodes||[]} waOn={d.waOn} count={rows.length}/>:null}
  <Card><CardHeader><CardTitle>Tagihan Jatuh Tempo</CardTitle><CardDescription>{d?.reminderPending||0} pengingat sudah dalam antrean • {d?.waPending||0} antrean WA menunggu total</CardDescription></CardHeader><CardContent>
  {!d&&!err?<p className="text-sm text-muted-foreground">Memuat…</p>:rows.length===0?<p className="text-sm text-muted-foreground">Tidak ada tagihan jatuh tempo pada tanggal ini.</p>:<div className="overflow-x-auto"><Table><TableHeader><TableRow><TableHead>Pelanggan</TableHead><TableHead>Nomor / Periode</TableHead><TableHead>Jatuh Tempo</TableHead><TableHead>Nominal</TableHead><TableHead>WA</TableHead><TableHead>Status Antrean</TableHead></TableRow></TableHeader><TableBody>
  {rows.map((r:any)=>(<TableRow key={r.id}><TableCell className="font-medium">{r.cname}</TableCell><TableCell><div className="font-mono text-xs">{r.nomor_tagihan}</div><div className="text-xs text-muted-foreground">{r.periode_bulan}</div></TableCell><TableCell>{formatTanggal(r.batas_bayar)}</TableCell><TableCell>{rupiah(r.total_tagihan)}</TableCell><TableCell>{r.whatsapp||'-'}</TableCell><TableCell>{r.wa_pending?<Badge variant="secondary">Sudah antre</Badge>:<Badge variant="outline">Belum</Badge>}</TableCell></TableRow>))}
  </TableBody></Table></div>}
  </CardContent></Card></div>);
}
export default function Page(){ return <React.Suspense fallback={<p className="text-sm text-muted-foreground">Memuat…</p>}><Inner/></React.Suspense>; }
