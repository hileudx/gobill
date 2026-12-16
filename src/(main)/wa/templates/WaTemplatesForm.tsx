// @ts-nocheck
import * as React from 'react'; import { toast } from 'sonner'; import { useRouter } from '@/lib/router';
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"; import { Button } from "@/components/ui/button"; import { Label } from "@/components/ui/label"; import { Textarea } from "@/components/ui/textarea"; import { Loader2 } from 'lucide-react';
import { refreshPage } from '@/lib/refresh';
export default function WaTemplatesForm({cfg}:any){
 const router = useRouter(); const [b,setB]=React.useState(false); const [f,setF]=React.useState({wa_tpl_tagihan:cfg.tpl_tagihan||'',wa_tpl_kwitansi:cfg.tpl_kwitansi||'',wa_tpl_aktivasi:cfg.tpl_aktivasi||'',wa_tpl_reminder:cfg.tpl_reminder||'',wa_salam_list:cfg.salam||''});
 const set=(k:string,v:string)=>setF((s:any)=>({...s,[k]:v}));
 async function submit(e:any){ e.preventDefault(); setB(true); try{ const r=await fetch('/api/wa_templates',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(f)}); const d=await r.json().catch(()=>({})); if(!r.ok||d.success===false){toast.error(d.message||'Gagal');return;} toast.success(d.message||'Template disimpan'); refreshPage(); }catch{toast.error('Gagal')} finally{setB(false);} }
 const F=({id,label,k,hint}:any)=>(<div className="space-y-1.5"><Label htmlFor={id}>{label}</Label><Textarea id={id} rows={4} value={(f as any)[k]} onChange={e=>set(k,e.target.value)}/>{hint?<p className="text-xs text-muted-foreground">{hint}</p>:null}</div>);
 return (<Card><CardHeader><CardTitle>Template Pesan</CardTitle></CardHeader><CardContent><form onSubmit={submit} className="space-y-4">
 <F id="tpl-tagihan" label="Template Tagihan" k="wa_tpl_tagihan" hint="Dikirim ke pelanggan saat tagihan dibuat / dikirim manual."/>
 <F id="tpl-kwitansi" label="Template Kwitansi" k="wa_tpl_kwitansi" hint="Dikirim setelah tagihan lunas."/>
 <F id="tpl-aktivasi" label="Template Aktivasi" k="wa_tpl_aktivasi" hint="Dikirim saat pelanggan baru terdaftar."/>
 <F id="tpl-reminder" label="Template Reminder" k="wa_tpl_reminder" hint="Dikirim oleh job reminder / tombol Antrekan Reminder."/>
 <F id="tpl-salam" label="Sapaan Pembuka (per baris)" k="wa_salam_list"/>
 <Button type="submit" disabled={b}>{b?<Loader2 className="animate-spin"/>:null}Simpan Template</Button></form></CardContent></Card>);
}
