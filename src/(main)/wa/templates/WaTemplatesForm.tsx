"use client";
// @ts-nocheck
import { apiFetch } from '@/lib/client/api';
import * as React from 'react'; import { toast } from 'sonner'; import { useRouter } from '@/lib/router';
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"; import { Button } from "@/components/ui/button"; import { Label } from "@/components/ui/label"; import { Textarea } from "@/components/ui/textarea"; import { Loader2 } from 'lucide-react';
import { refreshPage } from '@/lib/refresh';
// Field di luar komponen: kalau didefinisikan di dalam, tiap render bikin tipe baru → textarea remount, fokus/kursor mental.
const Field=({id,label,k,hint,value,onChange}:any)=>(<div className="space-y-1.5"><Label htmlFor={id}>{label}</Label><Textarea id={id} rows={4} value={value} onChange={e=>onChange(k,e.target.value)}/>{hint?<p className="text-xs text-muted-foreground">{hint}</p>:null}</div>);
export default function WaTemplatesForm({cfg}:any){
 const router = useRouter(); const [b,setB]=React.useState(false); const [f,setF]=React.useState({wa_tpl_tagihan:cfg.tpl_tagihan||'',wa_tpl_kwitansi:cfg.tpl_kwitansi||'',wa_tpl_aktivasi:cfg.tpl_aktivasi||'',wa_tpl_reminder:cfg.tpl_reminder||'',wa_salam_list:cfg.salam||''});
 const set=(k:string,v:string)=>setF((s:any)=>({...s,[k]:v}));
 async function submit(e:any){ e.preventDefault(); setB(true); try{ const r=await apiFetch('/api/wa_templates',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(f)}); const d=await r.json().catch(()=>({})); if(!r.ok||d.success===false){toast.error(d.message||'Gagal');return;} toast.success(d.message||'Template disimpan'); refreshPage(); }catch{toast.error('Gagal')} finally{setB(false);} }
 return (<Card><CardHeader><CardTitle>Template Pesan</CardTitle></CardHeader><CardContent><form onSubmit={submit} className="space-y-4">
 <Field id="tpl-tagihan" label="Template Tagihan" k="wa_tpl_tagihan" value={f.wa_tpl_tagihan} onChange={set} hint="Dikirim ke pelanggan saat tagihan dibuat / dikirim manual."/>
 <Field id="tpl-kwitansi" label="Template Kwitansi" k="wa_tpl_kwitansi" value={f.wa_tpl_kwitansi} onChange={set} hint="Dikirim setelah tagihan lunas."/>
 <Field id="tpl-aktivasi" label="Template Aktivasi" k="wa_tpl_aktivasi" value={f.wa_tpl_aktivasi} onChange={set} hint="Dikirim saat pelanggan baru terdaftar."/>
 <Field id="tpl-reminder" label="Template Reminder" k="wa_tpl_reminder" value={f.wa_tpl_reminder} onChange={set} hint="Dikirim oleh job reminder / tombol Antrekan Reminder."/>
 <Field id="tpl-salam" label="Sapaan Pembuka (per baris)" k="wa_salam_list" value={f.wa_salam_list} onChange={set}/>
 <Button type="submit" disabled={b}>{b?<Loader2 className="animate-spin"/>:null}Simpan Template</Button></form></CardContent></Card>);
}
