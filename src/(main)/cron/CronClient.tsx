"use client";
import { apiFetch } from '@/lib/client/api';
import * as React from 'react'; import { toast } from 'sonner'; import { useRouter } from '@/lib/router';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"; import { Button } from "@/components/ui/button"; import { Input } from "@/components/ui/input"; import { Label } from "@/components/ui/label"; import { Switch } from "@/components/ui/switch"; import { Badge } from "@/components/ui/badge"; import { Loader2, Play } from 'lucide-react';
import { refreshPage } from '@/lib/refresh';
import { formatTanggalWaktu } from '@/lib/client/format';
export default function CronClient({jobs,syncJobs}:any){
 const router = useRouter(); const [b,setB]=React.useState(false); const [runKey,setRunKey]=React.useState(''); const [retryId,setRetryId]=React.useState(0);
 const [vals,setVals]=React.useState(()=>Object.fromEntries(jobs.map((j:any)=>[j.key,{enabled:!!j.enabled,interval:String(j.interval||5)}])));
 const set=(k:string,field:string,v:any)=>setVals((s:any)=>({...s,[k]:{...s[k],[field]:v}}));
 async function save(){ setB(true); const body:any={}; for(const j of jobs){ body[`cron_${j.key}_enabled`]=vals[j.key]?.enabled?1:0; body[`cron_${j.key}_interval_min`]=vals[j.key]?.interval; } try{ const r=await apiFetch('/api/cron',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}); const d=await r.json().catch(()=>({})); if(!r.ok||d.success===false){toast.error(d.message||'Gagal');return;} toast.success(d.message||'OK'); refreshPage(); }catch{toast.error('Gagal')} finally{setB(false);} }
 async function run(key:string){ setRunKey(key); try{ const r=await apiFetch('/api/cron',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'run',key})}); const d=await r.json().catch(()=>({})); if(!r.ok||d.success===false){toast.error(d.message||'Gagal');return;} toast.success(d.message||'Job selesai'); refreshPage(); }catch{toast.error('Gagal')} finally{setRunKey('');} }
 async function retrySync(jobId:number){ setRetryId(jobId); try{ const r=await apiFetch('/api/cron',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'retry_sync',job_id:jobId})}); const d=await r.json().catch(()=>({})); if(!r.ok||d.success===false){toast.error(d.message||'Retry gagal');return;} toast.success(d.message||'Retry selesai'); refreshPage(); }catch{toast.error('Retry gagal')} finally{setRetryId(0);} }
 const syncList=syncJobs?.jobs||[];
 return (<div className="space-y-4">
  <Card><CardHeader><CardTitle className="flex items-center justify-between gap-2"><span>Sinkronisasi MikroTik (Outbox)</span>{syncJobs&&(syncJobs.pending||syncJobs.failed)?<Badge variant="destructive">{syncJobs.pending||0} pending • {syncJobs.failed||0} gagal</Badge>:<Badge variant="secondary">Bersih</Badge>}</CardTitle><CardDescription>Operasi ke MikroTik yang gagal (aktivasi PPPoE, isolir, voucher) dicatat di sini dan di-retry otomatis oleh job Sinkronisasi MikroTik. Retry manual tersedia per baris.</CardDescription></CardHeader>
  {syncList.length?<CardContent><div className="space-y-2">{syncList.map((j:any)=>(
   <div key={j.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2 text-sm">
    <div className="min-w-0"><span className="font-mono text-xs">{j.kind}</span>{j.nama_pelanggan?<span> • {j.nama_pelanggan}</span>:null} <Badge variant={j.status==='failed'?'destructive':'secondary'}>{j.status}</Badge>
    <p className="truncate text-xs text-muted-foreground">Percobaan {j.attempts}{j.last_error?` • ${j.last_error}`:''}</p></div>
    <Button type="button" size="sm" variant="outline" disabled={retryId===j.id} onClick={()=>retrySync(j.id)}>{retryId===j.id?<Loader2 className="animate-spin"/>:null}Retry</Button>
   </div>))}</div></CardContent>:null}
  </Card><div className="grid gap-4 lg:grid-cols-2">{jobs.map((j:any)=>(
  <Card key={j.key}><CardHeader><CardTitle className="flex items-center justify-between gap-2"><span>{j.name}</span>{j.running?<Badge variant="secondary">Berjalan...</Badge>:j.lastStatus==='ok'?<Badge>Terakhir OK</Badge>:j.lastStatus==='error'?<Badge variant="destructive">Terakhir Error</Badge>:null}</CardTitle><CardDescription>{j.desc}</CardDescription></CardHeader><CardContent>
  <div className="flex flex-wrap items-end gap-4">
   <div><Label htmlFor={"cron-aktif-"+j.key}>Aktif</Label><div className="mt-2"><Switch id={"cron-aktif-"+j.key} aria-label={`Aktif — ${j.name}`} checked={!!vals[j.key]?.enabled} onCheckedChange={v=>set(j.key,'enabled',v)}/></div></div>
   <div className="space-y-1.5"><Label htmlFor={"cron-"+j.key}>Interval (menit)</Label><Input id={"cron-"+j.key} type="number" min={j.key==='auto_isolir'?60:1} max="10080" className="w-32" value={vals[j.key]?.interval} onChange={e=>set(j.key,'interval',e.target.value)}/></div>
   <Button type="button" variant="outline" disabled={runKey===j.key} onClick={()=>run(j.key)}>{runKey===j.key?<Loader2 className="animate-spin"/>:<Play className="h-4 w-4"/>}Jalankan Sekarang</Button>
  </div>
  <p className="mt-3 text-xs text-muted-foreground">Terakhir: {formatTanggalWaktu(j.lastRun)}{j.lastStatus?` • ${j.lastStatus}`:''}{j.nextRun?` • ${j.nextRun}`:''}</p>
  {j.lastResult?<p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{j.lastResult}</p>:null}
  </CardContent></Card>
 ))}</div><Button disabled={b} onClick={save}>{b?<Loader2 className="animate-spin"/>:null}Simpan Pengaturan Cron</Button></div>);
}
