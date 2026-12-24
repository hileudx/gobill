"use client";
// @ts-nocheck
import { apiFetch } from '@/lib/client/api';
import * as React from 'react'; import { toast } from 'sonner';
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"; import { Button } from "@/components/ui/button"; import { Input } from "@/components/ui/input"; import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"; import { Loader2 } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { refreshPage } from '@/lib/refresh';
import { formatTanggal } from '@/lib/client/format';

// Form terkendali dari halaman; pratinjau sinkron otomatis. Gateway WA
// nonaktif TIDAK menonaktifkan tombol: pesan tetap diantrekan (sama
// seperti tagihan massal) dan terkirim setelah WA diaktifkan.
export default function ReminderForm({fields,setFields,periodes,waOn,hariTanggal,totalTagihan,penerimaBaru,sudahAntre,tanpaWa,loading,stale,previewErr,onRetry}:any){
 const [b,setB]=React.useState(false);
 const [confirmOpen,setConfirmOpen]=React.useState(false);
 const bisaEksekusi=!b&&!stale&&penerimaBaru>0;
 async function send(){
   if(!bisaEksekusi) return;
   setB(true);
   try{ const r=await apiFetch('/api/wa_send_reminder',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({hari:Number(fields.hari||0),periode:fields.periode||''})}); const d=await r.json().catch(()=>({})); if(!r.ok||d.success===false){toast.error(d.message||'Gagal mengantrekan reminder.');return;} setConfirmOpen(false); toast.success(d.message||'Reminder diantrekan.'); refreshPage(); }
   catch{toast.error('Gagal menghubungi server.');}
   finally{setB(false);}
 }
 return (<Card><CardHeader><CardTitle>Atur & Kirim Reminder</CardTitle></CardHeader><CardContent><div className="grid gap-3 sm:grid-cols-3">
 <div className="space-y-1.5"><Label htmlFor="rem-hari">Hari ke depan (H+)</Label><Input id="rem-hari" type="number" min="0" max="60" value={fields.hari} onChange={e=>setFields((s:any)=>({...s,hari:e.target.value}))}/></div>
 <div className="space-y-1.5"><Label>Periode</Label><Select value={fields.periode||'semua'} onValueChange={v=>setFields((s:any)=>({...s,periode:v==='semua'?'':v}))}><SelectTrigger aria-label="Periode reminder"><SelectValue/></SelectTrigger><SelectContent><SelectItem value="semua">Semua periode</SelectItem>{periodes.map((r:any)=><SelectItem key={r.periode_bulan} value={r.periode_bulan}>{r.periode_bulan}</SelectItem>)}</SelectContent></Select></div>
 <div className="flex items-end"><Button type="button" disabled={!bisaEksekusi} onClick={()=>setConfirmOpen(true)}>{loading?<Loader2 className="animate-spin"/>:null}Antrekan Reminder{stale?' (…)':` (${penerimaBaru})`}</Button></div>
 </div>
 {previewErr?<p className="mt-2 text-sm text-destructive">{previewErr} <button type="button" className="underline" onClick={onRetry}>Coba lagi</button></p>
  :stale?<p className="mt-2 text-sm text-muted-foreground">Menunggu pratinjau sinkron dengan hari/periode…</p>
  :penerimaBaru===0?<p className="mt-2 text-sm text-muted-foreground">Tidak ada penerima baru pada pratinjau ini{sudahAntre?` (${sudahAntre} sudah dalam antrean)`:''}{tanpaWa?` (${tanpaWa} tanpa nomor WA valid)`:''}.</p>:null}
 {!waOn?<p className="mt-2 text-sm text-muted-foreground">Gateway WA nonaktif — pesan tetap masuk antrean dan terkirim setelah WA diaktifkan.</p>:null}
 <Dialog open={confirmOpen} onOpenChange={(o:boolean)=>{ if(!b) setConfirmOpen(o); }}>
  <DialogContent>
   <DialogHeader><DialogTitle>Antrekan Reminder WA?</DialogTitle>
   <DialogDescription>Periksa ringkasan berikut — sesuai pratinjau yang sedang tampil.</DialogDescription></DialogHeader>
   <dl className="space-y-1.5 text-sm">
    <div className="flex justify-between gap-4"><dt className="text-muted-foreground">Jatuh tempo</dt><dd className="font-medium">{formatTanggal(hariTanggal)} (H-{fields.hari})</dd></div>
    <div className="flex justify-between gap-4"><dt className="text-muted-foreground">Periode</dt><dd className="font-medium">{fields.periode||'Semua periode'}</dd></div>
    <div className="flex justify-between gap-4"><dt className="text-muted-foreground">Tagihan pada pratinjau</dt><dd className="font-medium">{totalTagihan} tagihan</dd></div>
    <div className="flex justify-between gap-4"><dt className="text-muted-foreground">WA reminder diantrekan ke</dt><dd className="font-medium">{penerimaBaru} penerima</dd></div>
    {sudahAntre?<div className="flex justify-between gap-4"><dt className="text-muted-foreground">Sudah dalam antrean (dilewati)</dt><dd className="font-medium">{sudahAntre}</dd></div>:null}
    {tanpaWa?<div className="flex justify-between gap-4"><dt className="text-muted-foreground">Tanpa nomor WA valid (dilewati)</dt><dd className="font-medium">{tanpaWa}</dd></div>:null}
   </dl>
   {!waOn?<p className="text-xs text-muted-foreground">Gateway WA sedang nonaktif — pesan tetap masuk antrean dan terkirim setelah WA diaktifkan.</p>:null}
   <DialogFooter>
    <Button type="button" variant="outline" disabled={b} onClick={()=>setConfirmOpen(false)}>Batal</Button>
    <Button type="button" disabled={!bisaEksekusi} onClick={send}>{b?<Loader2 className="animate-spin"/>:null}Ya, Antrekan {penerimaBaru} Reminder</Button>
   </DialogFooter>
  </DialogContent>
 </Dialog>
 </CardContent></Card>);
}
