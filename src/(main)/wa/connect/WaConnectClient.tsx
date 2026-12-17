// @ts-nocheck
import * as React from 'react'; import { toast } from 'sonner';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"; import { Button } from "@/components/ui/button"; import { Badge } from "@/components/ui/badge"; import { Alert, AlertDescription } from "@/components/ui/alert"; import { Loader2, RefreshCw } from 'lucide-react';
async function call(action:string){ const r=await fetch('/api/gowa_qr?action='+encodeURIComponent(action)); const d=await r.json().catch(()=>({})); return {status:r.status,data:d}; }
export default function WaConnectClient({mode,initial}:any){
 const [status,setStatus]=React.useState(initial||null);
 const [qr,setQr]=React.useState<string|null>(null);
 const [qrExpire,setQrExpire]=React.useState<number>(0); // epoch ms kapan QR kedaluwarsa
 const [busy,setBusy]=React.useState(false);
 const [msg,setMsg]=React.useState('');
 const connRef=React.useRef<boolean>(!!(initial&&(initial.ok||initial.connected)));
 connRef.current=!!(status&&(status.ok||status.connected));

 // Polling read-only status: JANGAN fetch QR di sini. Tiap /login restart QR flow GOWA.
 async function refreshStatus(){ try{ const {data}=await call('status'); if(data.status){ const st=data.status; setStatus({...st,ok:st.connected,message:st.message}); } if(data.success===false&&data.message) setMsg(data.message); }catch{} }

 React.useEffect(()=>{ refreshStatus(); const t=setInterval(()=>{ if(!document.hidden) refreshStatus(); },5000); return ()=>clearInterval(t); },[]);

 // QR auto-refresh: satu kali saat mendekati kadaluwarsa, BUKAN tiap 5 dtk.
 React.useEffect(()=>{
  if(!qrExpire) return;
  const ms=Math.max(2000, qrExpire-Date.now()-2000);
  const t=setTimeout(()=>{
   if(!connRef.current){ void start(); } // QR baru bila masih belum terhubung
  }, ms);
  return ()=>clearTimeout(t);
 },[qrExpire]);

 async function start(){
  setBusy(true); setMsg('');
  try{
   const {status:s,data}=await call('start');
   if(data.already_logged_in||data.connected){ setQr(null); setQrExpire(0); refreshStatus(); toast.success(data.message||'Sudah terhubung.'); return; }
   if(data.qr_image_url){ setQr(data.qr_image_url); const dur=Number(data.qr_duration||30); setQrExpire(Date.now()+dur*1000); }
   if(s>=400||data.success===false){ toast.error(data.message||'Gagal membuat QR'); setMsg(data.message||'Gagal membuat QR.'); }
   else if(data.message){ toast.success(data.message); }
  }catch{ toast.error('Gagal menghubungi server'); setMsg('Gagal menghubungi server.'); }
  finally{ setBusy(false); }
 }

 async function act(action:string){
  if(action==='start'){ void start(); return; }
  if(action==='logout'||action==='stop'){
   setBusy(true);
   try{ const {status:s,data}=await call(action); if(data.message) setMsg(data.message); if(s>=400||data.success===false){ toast.error(data.message||'Gagal'); } else { toast.success(data.message||'Logout berhasil'); setQr(null); setQrExpire(0); } }catch{ toast.error('Gagal menghubungi server'); }finally{ setBusy(false); refreshStatus(); }
   return;
  }
  // action === 'status' manual
  setBusy(true);
  try{ await refreshStatus(); }finally{ setBusy(false); }
 }

 const connected=status?.ok||status?.connected;
 return (<div className="space-y-4">
 <Card><CardHeader><CardTitle className="flex items-center gap-2">Status Koneksi {connected?<Badge>Terhubung</Badge>:<Badge variant="destructive">Belum terhubung</Badge>}</CardTitle><CardDescription>{status?.message||'Memuat status...'}</CardDescription></CardHeader><CardContent>
 <div className="flex flex-wrap gap-2"><Button disabled={busy} onClick={()=>act('start')}>{busy?<Loader2 className="animate-spin"/>:null}Buat QR / Hubungkan</Button><Button variant="outline" disabled={busy} onClick={()=>act('status')}>Muat Ulang Status</Button>{connected?<Button variant="outline" disabled={busy} onClick={()=>act('logout')}>Logout</Button>:null}</div>
 {msg?<Alert className="mt-4"><AlertDescription>{msg}</AlertDescription></Alert>:null}
 </CardContent></Card>
 <Card><CardHeader><CardTitle>Scan QR</CardTitle><CardDescription>Pindai dengan WhatsApp &gt; Perangkat Tertaut. QR diperbarui otomatis sebelum kedaluwarsa — tidak perlu refresh manual.</CardDescription></CardHeader><CardContent>
 {qr?<div className="flex flex-col items-center gap-3"><img src={qr} alt="QR WhatsApp" className="w-64 rounded-lg border bg-white p-2"/><Button variant="outline" size="sm" disabled={busy} onClick={()=>{setQrExpire(0); void start();}}><RefreshCw className="h-4 w-4"/>QR Baru</Button></div>:<p className="text-sm text-muted-foreground">{connected?'Sudah terhubung — QR tidak diperlukan.':'QR belum tersedia. Klik “Buat QR / Hubungkan”.'}</p>}
 </CardContent></Card></div>);
}
