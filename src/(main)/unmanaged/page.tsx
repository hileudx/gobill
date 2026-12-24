"use client";
// @ts-nocheck
import { apiFetch } from '@/lib/client/api';
import * as React from 'react';
import { useSearchParams } from '@/lib/router';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import Pagination from '@/components/shared/Pagination';
import { toast } from 'sonner';
import { MonitorSmartphone, UserPlus } from 'lucide-react';
import { Button } from '@/components/ui/button';
function Inner(){
  const sp = useSearchParams()[0];
  const pg = sp?.get('page') || '';
  const [d,setD]=React.useState<any>(null); const [err,setErr]=React.useState(''); const [canRegister,setCanRegister]=React.useState(false);
  React.useEffect(()=>{ apiFetch('/api/me',{credentials:'same-origin'}).then(r=>r.json()).then((j:any)=>{ const perms=j?.permissions||[]; setCanRegister(perms.includes('customers.register')||j?.user?.role==='super_admin'); }).catch(()=>{}); },[]);
  React.useEffect(()=>{ const qs = new URLSearchParams(); if(pg) qs.set('page', pg);
    apiFetch('/api/unmanaged/data' + (qs.toString() ? '?' + qs.toString() : ''),{credentials:'same-origin'}).then(async r=>{ const j=await r.json().catch(()=>({})); if(r.status===401){window.location.replace('/login');return;} if(!j.success){setErr(j.message||'Gagal memuat data.');return;} setD(j); }).catch(()=>setErr('Tidak dapat menghubungi server.')); },[pg]);
  const rows=d?.rows||[], down=d?.down||[], total=d?.total??rows.length, page=d?.page||1, perPage=d?.perPage||25;
  return (<div className="stagger space-y-6"><div><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Pelanggan</p><h1 className="text-xl font-semibold sm:text-2xl">PPPoE Belum Terdaftar</h1><p className="text-sm text-muted-foreground">Sesi PPPoE yang aktif di MikroTik tapi belum terdaftar.</p></div>
  {err?<p className="text-sm text-destructive">{err}</p>:null}
  {down.length?<Alert variant="destructive"><AlertTitle>Router tidak terjangkau</AlertTitle><AlertDescription>{down.join(', ')}</AlertDescription></Alert>:null}
  <Card><CardHeader><CardTitle>Hasil Scan — {total} sesi</CardTitle><CardDescription>Dari {d?.routerCount||0} router</CardDescription></CardHeader><CardContent>
  {!d&&!err?<p className="text-sm text-muted-foreground">Memuat…</p>:rows.length===0?<p className="text-sm text-muted-foreground">Tidak ada sesi unmanaged — semua PPPoE aktif sudah terdaftar.</p>:<><div className="overflow-x-auto"><Table><TableHeader><TableRow><TableHead>Username</TableHead><TableHead>Router</TableHead><TableHead>IP</TableHead><TableHead>Service</TableHead><TableHead>Uptime</TableHead><TableHead>Aksi</TableHead></TableRow></TableHeader><TableBody>
  {rows.map((r:any,i:number)=>(<TableRow key={i}><TableCell className="font-mono text-xs">{r.username}</TableCell><TableCell>{r.router_name}</TableCell><TableCell>{r.ip}</TableCell><TableCell><Badge variant="secondary">{r.service}</Badge></TableCell><TableCell>{r.uptime}</TableCell><TableCell><span className="inline-flex flex-wrap items-center gap-1.5">{canRegister?<Button type="button" size="sm" asChild title={'Daftarkan sesi PPPoE '+(r.username||'')+' sebagai pelanggan baru'}><a href={'/customers/register?pppoe='+encodeURIComponent(r.username||'')+(r.router_id?'&router_id='+encodeURIComponent(r.router_id):'')}><UserPlus className="mr-1.5 h-3.5 w-3.5"/>Daftarkan</a></Button>:null}<UnmanagedRemoteButton r={r} /></span></TableCell></TableRow>))}
  </TableBody></Table></div><Pagination basePath="/unmanaged" params={{}} page={page} perPage={perPage} total={total} /></>}
  </CardContent></Card></div>);
}
function UnmanagedRemoteButton({ r }: any) {
  const [busy, setBusy] = React.useState(false); const [activeRouter, setActiveRouter] = React.useState(null);
  async function go() {
    setBusy(true);
    try {
      const res = await apiFetch('/api/remote_customer', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: r.username, router_id: r.router_id }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || d.success === false) { toast.error(d.message || 'Gagal remote'); }
      else { toast.success(d.message); setActiveRouter(d.router_id || null); if (d.url) window.open(d.url, '_blank', 'noopener,noreferrer'); }
    } catch { toast.error('Gagal menghubungi server'); } finally { setBusy(false); }
  }
  async function release() {
    try {
      const res = await apiFetch('/api/remote_release', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ router_id: activeRouter }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || d.success === false) { toast.error(d.message || 'Gagal melepas remote'); }
      else { toast.success(d.message); setActiveRouter(null); }
    } catch { toast.error('Gagal menghubungi server'); }
  }
  return (<span className="inline-flex items-center gap-1.5"><Button type="button" variant="outline" size="sm" className="shrink-0" title="Remote modem pelanggan" onClick={go} disabled={busy}><MonitorSmartphone className="mr-1.5 h-3.5 w-3.5" />{busy ? 'Menghubungkan…' : 'Remote'}</Button>{activeRouter ? <Button type="button" variant="ghost" size="sm" className="shrink-0" title="Selesai remote: lepas lock dan matikan rule NAT" onClick={release}>Selesai</Button> : null}</span>);
}
export default function Page(){ return <React.Suspense fallback={<p className="text-sm text-muted-foreground">Memuat…</p>}><Inner/></React.Suspense>; }
