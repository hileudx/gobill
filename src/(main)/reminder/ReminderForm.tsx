"use client";
// @ts-nocheck
import { apiFetch } from '@/lib/client/api';
import * as React from 'react'; import { toast } from 'sonner'; import { useRouter } from '@/lib/router';
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"; import { Button } from "@/components/ui/button"; import { Input } from "@/components/ui/input"; import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"; import { Loader2 } from 'lucide-react';
import { refreshPage } from '@/lib/refresh';
export default function ReminderForm({hari,periode,periodes,waOn,count}:any){
 const router = useRouter(); const [b,setB]=React.useState(false);
 const [h,setH]=React.useState(String(hari)); const [p,setP]=React.useState(periode||'');
 function goto(){ const q=new URLSearchParams(); if(h) q.set('hari',h); if(p&&p!=='semua') q.set('periode',p); router.push('/reminder?'+q.toString()); }
 async function send(){ if(count===0) return; setB(true); try{ const r=await apiFetch('/api/wa_send_reminder',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({hari:Number(h||0),periode:p==='semua'?'':p})}); const d=await r.json().catch(()=>({})); if(!r.ok||d.success===false){toast.error(d.message||'Gagal');return;} toast.success(d.message||'OK'); refreshPage(); }catch{toast.error('Gagal')} finally{setB(false);} }
 return (<Card><CardHeader><CardTitle>Atur & Kirim Reminder</CardTitle></CardHeader><CardContent><div className="grid gap-3 sm:grid-cols-3">
 <div className="space-y-1.5"><Label htmlFor="rem-hari">Hari ke depan (H+)</Label><Input id="rem-hari" type="number" min="0" max="60" value={h} onChange={e=>setH(e.target.value)}/></div>
 <div className="space-y-1.5"><Label>Periode</Label><Select value={p||'semua'} onValueChange={setP}><SelectTrigger><SelectValue/></SelectTrigger><SelectContent><SelectItem value="semua">Semua periode</SelectItem>{periodes.map((r:any)=><SelectItem key={r.periode_bulan} value={r.periode_bulan}>{r.periode_bulan}</SelectItem>)}</SelectContent></Select></div>
 <div className="flex items-end gap-2"><Button type="button" variant="outline" onClick={goto}>Tampilkan</Button><Button type="button" disabled={b||!waOn||count===0} onClick={send}>{b?<Loader2 className="animate-spin"/>:null}Antrekan Reminder{count!=null?` (${count})`:null}</Button></div>
 </div>{!waOn?<p className="mt-2 text-sm text-muted-foreground">WA nonaktif — tombol kirim dinonaktifkan.</p>:null}</CardContent></Card>);
}
