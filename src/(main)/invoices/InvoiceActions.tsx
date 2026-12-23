"use client";
// @ts-nocheck
import { apiFetch } from '@/lib/client/api';
import * as React from 'react'; import { toast } from 'sonner'; import { useRouter } from '@/lib/router';
import { CheckCircle2, Send, Printer } from 'lucide-react';
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { refreshPage } from '@/lib/refresh';
import { formatTanggal, formatTanggalWaktu } from '@/lib/client/format';
const METODE=[{v:'tunai',l:'Tunai'},{v:'transfer',l:'Transfer'},{v:'qris',l:'QRIS'},{v:'lainnya',l:'Lainnya'}];
export default function InvoiceActions({row,canAdmin,canWa}:any){
 const router = useRouter(); const [b,setB]=React.useState('');
 const paid=['paid','lunas'].includes(row.status);
 const [payOpen,setPayOpen]=React.useState(false); const [metode,setMetode]=React.useState('tunai');
 const [kirimKwitansi,setKirimKwitansi]=React.useState(true);
 const uid=React.useId(); const metodeId=uid+'-metode'; const kwitansiId=uid+'-kwitansi-wa';
 const rp0=(n:any)=>'Rp '+Number(n||0).toLocaleString('id-ID');
 async function act(key:string,url:string,body:any){ setB(key); try{ const r=await apiFetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}); const d=await r.json().catch(()=>({})); if(!r.ok||d.success===false){toast.error(d.message||'Gagal');return;} toast.success(d.message||'OK'); refreshPage(); }catch{toast.error('Gagal')} finally{setB('');} }
 async function pay(){ setB('pay'); try{ const r=await apiFetch('/api/pay_invoice',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({invoice_id:row.id,metode,kirim_kwitansi_wa:kirimKwitansi})}); const d=await r.json().catch(()=>({})); if(!r.ok||d.success===false){toast.error(d.message||'Gagal melunasi tagihan');return;} setPayOpen(false); if(d.kwitansi_wa==='gagal'){toast.warning('Lunas, tapi kwitansi WA gagal terkirim: '+(d.kwitansi_wa_pesan||'penyebab tidak diketahui'),{description:d.message});}else{toast.success(d.message||'Tagihan dilunasi.');} refreshPage(); }catch{toast.error('Gagal menghubungi server. Periksa status tagihan sebelum mencoba lagi.');} finally{setB('');} }
 const esc=(v:any)=>String(v??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
 function printKw(){
  const w=window.open('','_blank'); if(!w) return;
  const rp=(n:any)=>'Rp '+Number(n||0).toLocaleString('id-ID');
  const html=`<html><head><title>Kwitansi ${esc(row.nomor_tagihan)}</title><style>body{font-family:system-ui,sans-serif;padding:24px;color:#111}h2{margin:0 0 4px}.box{border:1px solid #333;padding:16px;max-width:480px}table{width:100%}td{padding:2px 0}.total{font-weight:700;font-size:18px}</style></head><body><div class="box"><h2>Kwitansi Pembayaran</h2><p>${esc(row.cname||'')}</p><table><tr><td>Nomor Tagihan</td><td>${esc(row.nomor_tagihan)}</td></tr><tr><td>Periode</td><td>${esc(row.periode_bulan||'-')}</td></tr><tr><td>Jatuh Tempo</td><td>${esc(formatTanggal(row.batas_bayar))}</td></tr><tr><td>Tanggal Lunas</td><td>${esc(formatTanggalWaktu(row.tanggal_bayar||row.tanggal_lunas))}</td></tr>${row.metode?`<tr><td>Metode</td><td>${esc(row.metode)}</td></tr>`:''}<tr><td class="total">Total Bayar</td><td class="total">${rp(row.total_tagihan)}</td></tr></table></div><script>onload=()=>print()<\/script></body></html>`;
  w.document.write(html); w.document.close();
 }
 return (<div className="flex items-center justify-end gap-1">
 {paid?<Button size="sm" variant="outline" onClick={printKw}><Printer className="h-4 w-4"/>Cetak</Button>:null}
 {canAdmin&&!paid?<><Button size="sm" disabled={b==='pay'} onClick={()=>setPayOpen(true)}><CheckCircle2 className="h-4 w-4"/>Lunasi</Button>
 <Dialog open={payOpen} onOpenChange={(o:boolean)=>{ if(b!=='pay') setPayOpen(o); }}>
  <DialogContent>
   <DialogHeader><DialogTitle>Lunasi Tagihan</DialogTitle>
   <DialogDescription>{row.nomor_tagihan} — {row.cname||''} • {rp0(row.total_tagihan)}. Pelanggan hanya diaktifkan kembali bila tidak ada tagihan nunggak lain.</DialogDescription></DialogHeader>
   <div className="space-y-3 py-2"><div className="space-y-2"><Label htmlFor={metodeId}>Metode pembayaran</Label>
   <Select value={metode} onValueChange={setMetode}><SelectTrigger id={metodeId}><SelectValue placeholder="Pilih metode"/></SelectTrigger>
   <SelectContent>{METODE.map((m:any)=><SelectItem key={m.v} value={m.v}>{m.l}</SelectItem>)}</SelectContent></Select></div>
   <div><label htmlFor={kwitansiId} className="flex cursor-pointer items-center gap-2 text-sm"><input id={kwitansiId} type="checkbox" checked={kirimKwitansi} onChange={e=>setKirimKwitansi(e.target.checked)} className="h-4 w-4 accent-primary"/><span>Kirim kwitansi via WA</span></label>
   <p className="mt-1 pl-6 text-xs text-muted-foreground">{row.whatsapp?('Dikirim ke '+row.whatsapp+' setelah lunas. Bila gagal, pembayaran tetap tercatat lunas.'):'Nomor WA pelanggan kosong — kwitansi tidak akan terkirim, tapi pembayaran tetap tercatat lunas.'}</p></div></div>
   <DialogFooter><Button variant="outline" onClick={()=>setPayOpen(false)} disabled={b==='pay'}>Batal</Button>
   <Button disabled={b==='pay'||!metode} onClick={pay}>{b==='pay'?'Memproses…':'Konfirmasi Lunas'}</Button></DialogFooter>
  </DialogContent></Dialog></>:null}
 {canWa?<Button size="sm" variant="outline" disabled={b==='wa'} title={paid?'Kirim kwitansi via WA':'Kirim tagihan via WA'} onClick={()=>act('wa','/api/wa_send_invoice',{invoice_id:row.id})}><Send className="h-4 w-4"/>{b==='wa'?'Mengirim…':paid?'Kwitansi':'Kirim Tagihan'}</Button>:null}
 </div>);
}
