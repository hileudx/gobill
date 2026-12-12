'use client';
// @ts-nocheck
import * as React from 'react'; import { toast } from 'sonner';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"; import { Button } from "@/components/ui/button"; import { Badge } from "@/components/ui/badge"; import { Alert, AlertDescription } from "@/components/ui/alert"; import { Loader2, RefreshCw, LogOut, Power } from 'lucide-react';
async function call(action:string){ const r=await fetch('/api/gowa_qr?action='+encodeURIComponent(action)); const d=await r.json().catch(()=>({})); return {status:r.status,data:d}; }
export default function WaConnectClient({mode,initial}:any){
 const [status,setStatus]=React.useState(initial||null); const [qr,setQr]=React.useState<string|null>(null); const [busy,setBusy]=React.useState(false); const [msg,setMsg]=React.useState('');
 async function refresh(){ try{ const {data}=await call('status'); if(data.status) setStatus({...data.status,ok:data.status.connected,message:data.status.message}); if(data.qr_image_url) setQr(data.qr_image_url); if(data.success===false&&data.message) setMsg(data.message); }catch{} }
 React.useEffect(()=>{ refresh(); const t=setInterval(()=>{ if(!document.hidden) refresh(); },5000); return ()=>clearInterval(t); },[]);
 async function act(action:string){ setBusy(true); try{ const {status:s,data}=await call(action); if(data.message) setMsg(data.message); if(data.qr_image_url) setQr(data.qr_image_url); if(data.status) setStatus(data.status); if(s>=400||data.success===false){ toast.error(data.message||'Gagal'); } else if(data.message){ toast.success(data.message); } if(action==='logout'||action==='stop'){ setQr(null); } }catch{ toast.error('Gagal menghubungi server'); } finally{ setBusy(false); refresh(); } }
 const connected=status?.ok||status?.connected;
 return (<div className="space-y-4">
 <Card><CardHeader><CardTitle className="flex items-center gap-2">Status Koneksi {connected?<Badge>Terhubung</Badge>:<Badge variant="destructive">Belum terhubung</Badge>}</CardTitle><CardDescription>{status?.message||'Memuat status...'}</CardDescription></CardHeader><CardContent>
 <div className="flex flex-wrap gap-2"><Button disabled={busy} onClick={()=>act('start')}>{busy?<Loader2 className="animate-spin"/>:null}Buat QR / Hubungkan</Button><Button variant="outline" disabled={busy} onClick={()=>act('status')}>Muat Ulang Status</Button>{mode==='baileys'?<><Button variant="outline" disabled={busy} onClick={()=>act('stop')}><Power className="h-4 w-4"/>Hentikan</Button><Button variant="destructive" disabled={busy} onClick={()=>act('logout')}><LogOut className="h-4 w-4"/>Logout / Ganti Nomor</Button></>:null}</div>
 {msg?<Alert className="mt-4"><AlertDescription>{msg}</AlertDescription></Alert>:null}
 </CardContent></Card>
 <Card><CardHeader><CardTitle>Scan QR</CardTitle><CardDescription>Pindai dengan WhatsApp &gt; Perangkat Tertaut. QR berganti berkala — klik Buat QR bila kedaluwarsa.</CardDescription></CardHeader><CardContent>
 {qr?<div className="flex flex-col items-center gap-3">{/* eslint-disable-next-line @next/next/no-img-element */}<img src={qr} alt="QR WhatsApp" className="w-64 rounded-lg border bg-white p-2"/><Button variant="outline" size="sm" onClick={()=>{setQr(null); act('start');}}><RefreshCw className="h-4 w-4"/>QR Baru</Button></div>:<p className="text-sm text-muted-foreground">QR belum tersedia. Klik “Buat QR / Hubungkan”.</p>}
 </CardContent></Card></div>);
}
