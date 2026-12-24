"use client";
import { apiFetch } from '@/lib/client/api';
import * as React from 'react'; import { toast } from 'sonner'; import { useRouter } from '@/lib/router';
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"; import { Button } from "@/components/ui/button"; import { Input } from "@/components/ui/input"; import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch"; import { Loader2 } from 'lucide-react';
import { refreshPage } from '@/lib/refresh';
export default function WaSettingsForm({cfg}:any){
 const router = useRouter(); const [b,setB]=React.useState(false); const [test,setTest]=React.useState('');
 const [f,setF]=React.useState({ wa_gateway_mode:'gowa', wa_enabled:!!cfg.enabled, wa_api_url:cfg.url||'', wa_api_token:cfg.token||'', wa_device_id:cfg.device||'', wa_delay_detik:String(cfg.delay??15), wa_jitter_detik:String(cfg.jitter??10), wa_max_per_run:String(cfg.maxrun??20), wa_jam_mulai:cfg.mulai||'07:00', wa_jam_selesai:cfg.selesai||'21:00', wa_public_base:cfg.public_base||'', wa_kwitansi_image:!!cfg.img });
 const set=(k:string,v:any)=>setF((s:any)=>({...s,[k]:v}));
 async function submit(e:any){ e.preventDefault(); setB(true); try{ const r=await apiFetch('/api/wa_settings',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(f)}); const d=await r.json().catch(()=>({})); if(!r.ok||d.success===false){toast.error(d.message||'Gagal');return;} toast.success(d.message||'Pengaturan disimpan'); refreshPage(); }catch{toast.error('Gagal')} finally{setB(false);} }
 async function sendTest(){ if(!test.trim()){toast.error('Isi nomor tujuan tes.');return;} try{ const r=await apiFetch('/api/wa_settings',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'test',test_target:test})}); const d=await r.json().catch(()=>({})); if(!r.ok||d.success===false){toast.error(d.message||'Tes gagal');return;} toast.success(d.message||'Terkirim'); }catch{toast.error('Gagal')} }
 return (<div className="space-y-4">
 <Card><CardHeader><CardTitle>Konfigurasi Gateway</CardTitle></CardHeader><CardContent><form onSubmit={submit} className="space-y-4">
 <div className="space-y-1.5"><Label htmlFor="wa-enabled">Gateway WhatsApp Aktif</Label><div className="flex h-9 items-center"><Switch id="wa-enabled" aria-label="Gateway WhatsApp aktif" checked={f.wa_enabled} onCheckedChange={v=>set('wa_enabled',v)}/></div></div>
 <div className="grid gap-3 sm:grid-cols-2"><div className="space-y-1.5"><Label htmlFor="wa-url">Base URL GOWA</Label><Input id="wa-url" value={f.wa_api_url} onChange={e=>set('wa_api_url',e.target.value)} placeholder="http://127.0.0.1:3000"/></div><div className="space-y-1.5"><Label htmlFor="wa-token">Token / Basic Auth</Label><Input id="wa-token" type="password" autoComplete="off" value={f.wa_api_token} onChange={e=>set('wa_api_token',e.target.value)} placeholder={cfg.has_token?'Token tersimpan — isi hanya bila ingin mengganti':'Isi token / basic auth GOWA'}/></div><div className="space-y-1.5"><Label htmlFor="wa-dev">Device ID</Label><Input id="wa-dev" value={f.wa_device_id} onChange={e=>set('wa_device_id',e.target.value)}/></div></div>
 <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
 <div className="space-y-1.5"><Label htmlFor="wa-delay">Jeda antar pesan (detik)</Label><Input id="wa-delay" type="number" min="0" max="3600" value={f.wa_delay_detik} onChange={e=>set('wa_delay_detik',e.target.value)}/></div>
 <div className="space-y-1.5"><Label htmlFor="wa-jit">Jitter (detik)</Label><Input id="wa-jit" type="number" min="0" max="3600" value={f.wa_jitter_detik} onChange={e=>set('wa_jitter_detik',e.target.value)}/></div>
 <div className="space-y-1.5"><Label htmlFor="wa-max">Maks. per run</Label><Input id="wa-max" type="number" min="1" max="500" value={f.wa_max_per_run} onChange={e=>set('wa_max_per_run',e.target.value)}/></div>
 <div className="space-y-1.5"><Label htmlFor="wa-base">Public Base URL</Label><Input id="wa-base" value={f.wa_public_base} onChange={e=>set('wa_public_base',e.target.value)} placeholder="https://domain-anda"/></div>
 <div className="space-y-1.5"><Label htmlFor="wa-mulai">Jam Mulai Kirim</Label><Input id="wa-mulai" type="time" value={f.wa_jam_mulai} onChange={e=>set('wa_jam_mulai',e.target.value)}/></div>
 <div className="space-y-1.5"><Label htmlFor="wa-selesai">Jam Selesai Kirim</Label><Input id="wa-selesai" type="time" value={f.wa_jam_selesai} onChange={e=>set('wa_jam_selesai',e.target.value)}/></div>
 <div className="space-y-1.5"><Label htmlFor="wa-kwitansi-image">Kwitansi Gambar</Label><div className="flex h-9 items-center"><Switch id="wa-kwitansi-image" aria-label="Kwitansi gambar" checked={f.wa_kwitansi_image} onCheckedChange={v=>set('wa_kwitansi_image',v)}/></div></div>
 </div>
 <Button type="submit" disabled={b}>{b?<Loader2 className="animate-spin"/>:null}Simpan Pengaturan</Button>
 </form></CardContent></Card>
 <Card><CardHeader><CardTitle>Tes Kirim</CardTitle></CardHeader><CardContent><div className="flex flex-wrap items-end gap-3"><div className="space-y-1.5"><Label htmlFor="wa-test">Nomor Tujuan</Label><Input id="wa-test" value={test} onChange={e=>setTest(e.target.value)} placeholder="081234567890"/></div><Button type="button" variant="outline" onClick={sendTest}>Kirim Tes</Button></div></CardContent></Card>
 </div>);
}
