'use client';
// @ts-nocheck
import * as React from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Loader2, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { apiPost } from '@/components/shared/ui';

export default function RegisterForm({ packages, routers }: any){
  const router = useRouter();
  const [form, setForm] = React.useState({ name:'', address:'', phone:'', username_pppoe:'', router_id:'', package_id:'' });
  const [secrets, setSecrets] = React.useState<any[]>([]);
  const [loadingSecrets, setLoadingSecrets] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const set=(k:string,v:string)=>setForm((f:any)=>({...f,[k]:v}));
  async function loadSecrets(rid:string){
    if(!rid){ setSecrets([]); return; }
    setLoadingSecrets(true);
    try{ const r=await fetch(`/api/ppp_secrets?router_id=${rid}`); const d=await r.json().catch(()=>({}));
      if(d.success) setSecrets(d.secrets||[]); else { toast.error(d.message||'Gagal ambil secret'); setSecrets([]); }
    }catch{ toast.error('Gagal konek server'); } finally{ setLoadingSecrets(false); }
  }
  async function submit(e:any){
    e.preventDefault(); setBusy(true);
    const idPelanggan = (form.username_pppoe||'').trim();
    const { ok, data } = await apiPost('/api/customers', { ...form, password_pppoe: idPelanggan });
    setBusy(false);
    if(!ok||data.success===false){ toast.error(data.message||'Gagal menambahkan'); return; }
    toast.success(data.message||'Pelanggan ditambahkan'); router.push('/customers?status=aktif'); router.refresh();
  }
  return (
    <Card className="max-w-3xl">
      <CardHeader><CardTitle>Form Registrasi</CardTitle><CardDescription>WA aktivasi otomatis diantrekan bila gateway aktif.</CardDescription></CardHeader>
      <CardContent>
        <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5 sm:col-span-2"><Label htmlFor="r-name">Nama Pelanggan *</Label><Input id="r-name" value={form.name} onChange={e=>set('name',e.target.value)} required /></div>
          <div className="space-y-1.5 sm:col-span-2"><Label htmlFor="r-address">Alamat</Label><Input id="r-address" value={form.address} onChange={e=>set('address',e.target.value)} /></div>
          <div className="space-y-1.5"><Label htmlFor="r-phone">WhatsApp</Label><Input id="r-phone" value={form.phone} onChange={e=>set('phone',e.target.value)} placeholder="08xxxxxxxxxx" /></div>
          <div className="space-y-1.5"><Label>Paket *</Label><Select value={form.package_id||undefined} onValueChange={v=>set('package_id',v)} required><SelectTrigger><SelectValue placeholder="Pilih paket" /></SelectTrigger><SelectContent>{packages.map((p:any)=><SelectItem key={p.id} value={String(p.id)}>{p.nama_paket}</SelectItem>)}</SelectContent></Select></div>
          <div className="space-y-1.5"><Label>Router</Label><Select value={form.router_id||undefined} onValueChange={v=>{ set('router_id',v); loadSecrets(v); }}><SelectTrigger><SelectValue placeholder="Pilih router (opsional)" /></SelectTrigger><SelectContent>{routers.map((r:any)=><SelectItem key={r.id} value={String(r.id)}>{r.lokasi_site||r.ip_address}</SelectItem>)}</SelectContent></Select></div>
          <div className="space-y-1.5">
            <Label htmlFor="r-pppoe">ID Pelanggan</Label>
            <div className="flex gap-2">
              <Input id="r-pppoe" value={form.username_pppoe} onChange={e=>set('username_pppoe',e.target.value)} placeholder="Kosong = otomatis / pilih dari MikroTik" list="pppoe-list" />
              <Button type="button" variant="outline" size="icon" title="Muat secret dari MikroTik" disabled={loadingSecrets||!form.router_id} onClick={()=>loadSecrets(form.router_id)}>{loadingSecrets?<Loader2 className="animate-spin h-4 w-4"/>:<RefreshCw className="h-4 w-4"/>}</Button>
            </div>
            <datalist id="pppoe-list">{secrets.map((s:any)=><option key={s.name} value={s.name}>{s.profile}</option>)}</datalist>
            {secrets.length?<p className="text-xs text-muted-foreground">{secrets.length} secret termuat dari MikroTik — pilih yang sudah ada, atau kosongkan agar sistem membuat secret baru saat registrasi.</p>:null}
          </div>
          <p className="text-xs text-muted-foreground sm:col-span-2">ID Pelanggan dipakai sebagai username &amp; password PPPoE di MikroTik. Kosongkan bila ingin ID dibuat otomatis.</p>
          <div className="flex gap-2 sm:col-span-2 pt-2"><Button type="submit" disabled={busy}>{busy?<Loader2 className="animate-spin"/>:null}Tambah Pelanggan</Button></div>
        </form>
      </CardContent>
    </Card>
  );
}
