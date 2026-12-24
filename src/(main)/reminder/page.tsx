"use client";
// @ts-nocheck
import { apiFetch } from '@/lib/client/api';
import * as React from 'react';
import { useSearchParams } from '@/lib/router';
import { rupiah, formatTanggal, waNormalizePhone } from '@/lib/client/format';
import ReminderForm from './ReminderForm';
import CustomerNameLink from '@/components/shared/CustomerNameLink';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Loader2 } from 'lucide-react';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

// Pratinjau sinkron otomatis saat hari/periode berubah (debounce 400ms).
// Selama belum sinkron (memuat/gagal/input tidak valid) tombol antrekan
// nonaktif — yang diantrekan selalu persis yang terlihat di pratinjau.
function Inner(){
  const sp = useSearchParams()[0];
  const [fields,setFields]=React.useState<any>(null); // {hari: string, periode: string('' = semua)}
  const [preview,setPreview]=React.useState<any>(null); // respons /api/reminder/data + key
  const [loading,setLoading]=React.useState(false);
  const [previewErr,setPreviewErr]=React.useState('');
  const [err,setErr]=React.useState('');
  const seqRef=React.useRef(0);
  const initialHari=sp?.get('hari')||''; const initialPeriode=sp?.get('periode')||'';

  const hariValid=(h:any)=>/^\d+$/.test(String(h))&&Number(h)>=0&&Number(h)<=60;
  const currentKey=fields?(hariValid(fields.hari)?String(Number(fields.hari)):'tidak-valid')+'|'+fields.periode:'';
  const stale=!!fields&&(!preview||preview.key!==currentKey);

  const fetchPreview=React.useCallback(async(hari:string,periode:string,awal=false)=>{
    const seq=++seqRef.current;
    const qs=new URLSearchParams(); qs.set('hari',String(Number(hari))); if(periode)qs.set('periode',periode);
    setLoading(true); if(!awal) setPreviewErr('');
    try{
      const r=await apiFetch('/api/reminder/data?'+qs.toString(),{credentials:'same-origin'});
      const j=await r.json().catch(()=>({}));
      if(seq!==seqRef.current) return;
      if(r.status===401){window.location.replace('/login');return;}
      if(r.status===403){window.location.replace('/dashboard');return;}
      if(!r.ok||!j.success){ if(awal) setErr(j.message||'Gagal memuat data.'); else setPreviewErr(j.message||'Gagal memperbarui pratinjau.'); return; }
      setErr(''); setPreviewErr('');
      setPreview({...j,key:String(j.hari)+'|'+(j.periode||'')});
      if(awal) setFields({hari:String(j.hari),periode:j.periode||''});
    }catch{ if(seq===seqRef.current){ if(awal) setErr('Tidak dapat menghubungi server.'); else setPreviewErr('Tidak dapat menghubungi server untuk memperbarui pratinjau.'); } }
    finally{ if(seq===seqRef.current) setLoading(false); }
  },[]);

  React.useEffect(()=>{ fetchPreview(hariValid(initialHari)?initialHari:'1',/^\d{4}-\d{2}$/.test(initialPeriode)?initialPeriode:'',true); },[initialHari,initialPeriode,fetchPreview]);

  React.useEffect(()=>{
    if(!fields||!stale) return;
    if(!hariValid(fields.hari)){ setPreviewErr('Hari harus bilangan 0–60.'); return; }
    const t=setTimeout(()=>fetchPreview(fields.hari,fields.periode),400);
    return ()=>clearTimeout(t);
  },[fields,stale,fetchPreview]);

  const rows=preview?.rows||[];
  const penerimaBaru=rows.filter((r:any)=>waNormalizePhone(r.whatsapp)&&!r.wa_pending).length;
  const sudahAntre=rows.filter((r:any)=>r.wa_pending).length;
  const tanpaWa=rows.filter((r:any)=>!waNormalizePhone(r.whatsapp)).length;
  const belumSinkron=stale||loading||!!previewErr;
  return (<div className="stagger space-y-6"><div><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">WhatsApp</p><h1 className="text-xl font-semibold sm:text-2xl">Reminder WA</h1><p className="text-sm text-muted-foreground">{preview?<>Jatuh tempo {formatTanggal(preview.hariTanggal)} (H-{preview.hari}) — {rows.length} tagihan{preview.periode?', periode '+preview.periode:''}.{belumSinkron?' Pratinjau sedang diperbarui…':''}</>:'Memuat…'}</p></div>
  {err?<p className="text-sm text-destructive">{err}</p>:null}
  {preview&&!preview.waOn?<Alert variant="destructive"><AlertTitle>Gateway WhatsApp nonaktif</AlertTitle><AlertDescription>Pesan tetap masuk antrean dan terkirim setelah WA diaktifkan.</AlertDescription></Alert>:null}
  {fields&&preview?<ReminderForm fields={fields} setFields={setFields} periodes={preview.periodes||[]} waOn={preview.waOn} hariTanggal={preview.hariTanggal} totalTagihan={rows.length} penerimaBaru={penerimaBaru} sudahAntre={sudahAntre} tanpaWa={tanpaWa} loading={loading} stale={belumSinkron} previewErr={previewErr} onRetry={()=>hariValid(fields.hari)&&fetchPreview(fields.hari,fields.periode)}/>:null}
  <Card><CardHeader><CardTitle>Tagihan Jatuh Tempo</CardTitle><CardDescription>{preview?.reminderPending||0} pengingat sudah dalam antrean • {preview?.waPending||0} antrean WA menunggu total</CardDescription></CardHeader><CardContent>
  {loading?<p className="mb-3 flex items-center gap-2 text-sm text-muted-foreground" role="status"><Loader2 className="h-4 w-4 animate-spin"/>Memperbarui pratinjau…</p>:null}
  {previewErr?<Alert variant="destructive" className="mb-3"><AlertTitle>Pratinjau belum sinkron</AlertTitle><AlertDescription><span>{previewErr} Data di bawah mungkin basi dan tombol antrekan dinonaktifkan sampai pratinjau sinkron lagi. </span>{fields&&hariValid(fields.hari)?<Button type="button" size="sm" variant="outline" className="ml-1" onClick={()=>fetchPreview(fields.hari,fields.periode)}>Coba lagi</Button>:null}</AlertDescription></Alert>
  :stale&&fields?<Alert className="mb-3"><AlertTitle>Pratinjau belum sinkron</AlertTitle><AlertDescription>Hari/periode berubah — menunggu pratinjau terbaru sebelum reminder bisa diantrekan.</AlertDescription></Alert>:null}
  <div className={belumSinkron?'opacity-60':''} aria-busy={loading}>
  {!preview&&!err?<p className="text-sm text-muted-foreground">Memuat…</p>:rows.length===0?<p className="text-sm text-muted-foreground">Tidak ada tagihan jatuh tempo pada tanggal ini.</p>:<div className="overflow-x-auto"><Table><TableHeader><TableRow><TableHead>Pelanggan</TableHead><TableHead>Nomor / Periode</TableHead><TableHead>Jatuh Tempo</TableHead><TableHead>Nominal</TableHead><TableHead>WA</TableHead><TableHead>Status Antrean</TableHead></TableRow></TableHeader><TableBody>
  {rows.map((r:any)=>(<TableRow key={r.id}><TableCell><CustomerNameLink id={r.customer_id} name={r.cname}/></TableCell><TableCell><div className="font-mono text-xs">{r.nomor_tagihan}</div><div className="text-xs text-muted-foreground">{r.periode_bulan}</div></TableCell><TableCell>{formatTanggal(r.batas_bayar)}</TableCell><TableCell>{rupiah(r.total_tagihan)}</TableCell><TableCell>{r.whatsapp||'-'}</TableCell><TableCell>{r.wa_pending?<Badge variant="secondary">Sudah antre</Badge>:<Badge variant="outline">Belum</Badge>}</TableCell></TableRow>))}
  </TableBody></Table></div>}
  </div>
  </CardContent></Card></div>);
}
export default function Page(){ return <React.Suspense fallback={<p className="text-sm text-muted-foreground">Memuat…</p>}><Inner/></React.Suspense>; }
