'use client';
// @ts-nocheck
import * as React from 'react'; import { toast } from 'sonner'; import { useRouter } from 'next/navigation';
import { CheckCircle2, Send, Printer } from 'lucide-react';
import { Button } from "@/components/ui/button";
export default function InvoiceActions({row,canAdmin}:any){
 const router=useRouter(); const [b,setB]=React.useState('');
 const paid=['paid','lunas'].includes(row.status);
 async function act(key:string,url:string,body:any){ setB(key); try{ const r=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}); const d=await r.json().catch(()=>({})); if(!r.ok||d.success===false){toast.error(d.message||'Gagal');return;} toast.success(d.message||'OK'); router.refresh(); }catch{toast.error('Gagal')} finally{setB('');} }
 const esc=(v:any)=>String(v??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
 function printKw(){
  const w=window.open('','_blank'); if(!w) return;
  const rp=(n:any)=>'Rp '+Number(n||0).toLocaleString('id-ID');
  const html=`<html><head><title>Kwitansi ${esc(row.nomor_tagihan)}</title><style>body{font-family:system-ui,sans-serif;padding:24px;color:#111}h2{margin:0 0 4px}.box{border:1px solid #333;padding:16px;max-width:480px}table{width:100%}td{padding:2px 0}.total{font-weight:700;font-size:18px}</style></head><body><div class="box"><h2>Kwitansi Pembayaran</h2><p>${esc(row.cname||'')}</p><table><tr><td>Nomor Tagihan</td><td>${esc(row.nomor_tagihan)}</td></tr><tr><td>Periode</td><td>${esc(row.periode_bulan||'-')}</td></tr><tr><td>Jatuh Tempo</td><td>${esc(row.batas_bayar||'-')}</td></tr><tr><td>Tanggal Lunas</td><td>${esc(row.tanggal_bayar||row.tanggal_lunas||'-')}</td></tr><tr><td class="total">Total Bayar</td><td class="total">${rp(row.total_tagihan)}</td></tr></table></div><script>onload=()=>print()<\/script></body></html>`;
  w.document.write(html); w.document.close();
 }
 return (<div className="flex items-center justify-end gap-1">
 {paid?<Button size="sm" variant="outline" onClick={printKw}><Printer className="h-4 w-4"/>Cetak</Button>:null}
 {canAdmin&&!paid?<Button size="sm" disabled={b==='pay'} onClick={()=>{ if(confirm('Lunasi tagihan '+row.nomor_tagihan+'? Pelanggan akan langsung diaktifkan di MikroTik.')) act('pay','/api/pay_invoice',{invoice_id:row.id}); }}><CheckCircle2 className="h-4 w-4"/>Lunasi</Button>:null}
 {canAdmin?<Button size="sm" variant="outline" disabled={b==='wa'} onClick={()=>act('wa','/api/wa_send_invoice',{invoice_id:row.id})}><Send className="h-4 w-4"/>WA</Button>:null}
 </div>);
}
