"use client";
import { apiFetch } from '@/lib/client/api';
import * as React from 'react';
import { useRouter } from '@/lib/router';
import { toast } from 'sonner';
import { Loader2, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

export default function RegisterForm({ packages, routers, prefillPppoe, prefillRouterId }: any){
  const router = useRouter();
  // Prefill username PPPoE + router asal (dari PPPoE Belum Terdaftar);
  // router hanya dipilih bila ID-nya benar ada di daftar router.
  const validPrefillRouter = prefillRouterId && (routers||[]).some((r:any)=>String(r.id)===String(prefillRouterId)) ? String(prefillRouterId) : '';
  const [form, setForm] = React.useState({ name:'', address:'', phone:'', username_pppoe: prefillPppoe||'', router_id: validPrefillRouter, package_id:'' });
  const [secrets, setSecrets] = React.useState<any[]>([]);
  const [loadingSecrets, setLoadingSecrets] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [foto, setFoto] = React.useState<File | null>(null);
  const [fotoPreview, setFotoPreview] = React.useState('');
  const set=(k:string,v:string)=>setForm((f:any)=>({...f,[k]:v}));
  function pilihFoto(e: any) { const file = e.target.files?.[0] || null; setFoto(file); if (fotoPreview) URL.revokeObjectURL(fotoPreview); setFotoPreview(file ? URL.createObjectURL(file) : ''); }
  async function loadSecrets(rid:string){
    if(!rid){ setSecrets([]); return; }
    setLoadingSecrets(true);
    try{ const r=await apiFetch(`/api/ppp_secrets?router_id=${rid}`); const d=await r.json().catch(()=>({}));
      if(d.success) setSecrets(d.secrets||[]); else { toast.error(d.message||'Gagal ambil secret'); setSecrets([]); }
    }catch{ toast.error('Gagal konek server'); } finally{ setLoadingSecrets(false); }
  }
  async function submit(e:any){
    e.preventDefault(); setBusy(true);
    const fd = new FormData();
    fd.append('name', form.name); fd.append('address', form.address||''); fd.append('phone', form.phone||'');
    // Password PPPoE tidak dikirim: password default sama dengan username
    // (keputusan pemilik); secret lama passwordnya tidak diubah.
    fd.append('username_pppoe', form.username_pppoe||''); fd.append('password_pppoe', '');
    if (form.router_id) fd.append('router_id', String(form.router_id));
    fd.append('package_id', String(form.package_id||''));
    if (foto) fd.append('foto_rumah', foto);
    const res = await apiFetch('/api/customers', { method: 'POST', body: fd }).catch(() => null);
    const data = res ? await res.json().catch(() => ({})) : {};
    const ok = !!res?.ok;
    setBusy(false);
    if(!ok||data.success===false){ toast.error(data.message||'Gagal menambahkan'); return; }
    const newId = data.id ?? data.customer_id;
    toast.success(data.message||'Pelanggan ditambahkan');
    if(newId){ window.location.replace(`/customers/detail?id=${newId}`); } else { router.push('/customers?status=aktif'); }
  }
  return (
    <Card className="max-w-3xl">
      <CardHeader><CardTitle>Form Registrasi</CardTitle><CardDescription>WA aktivasi otomatis diantrekan bila gateway aktif.</CardDescription></CardHeader>
      <CardContent>
        <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
          {prefillPppoe?<p className="rounded-md border bg-muted/50 px-3 py-2 text-sm sm:col-span-2">Mendaftarkan sesi PPPoE <span className="font-mono font-medium">{prefillPppoe}</span>{validPrefillRouter?' dari router asal sesi tersebut':''} — lengkapi nama &amp; paket, lalu simpan.</p>:null}
          <div className="space-y-1.5 sm:col-span-2"><Label htmlFor="r-name">Nama Pelanggan *</Label><Input id="r-name" value={form.name} onChange={e=>set('name',e.target.value)} required /></div>
          <div className="space-y-1.5 sm:col-span-2"><Label htmlFor="r-address">Alamat</Label><Input id="r-address" value={form.address} onChange={e=>set('address',e.target.value)} /></div>
          <div className="space-y-1.5"><Label htmlFor="r-phone">WhatsApp</Label><Input id="r-phone" value={form.phone} onChange={e=>set('phone',e.target.value)} placeholder="08xxxxxxxxxx" /></div>
          <div className="space-y-1.5"><Label htmlFor="r-paket">Paket *</Label><Select value={form.package_id||undefined} onValueChange={v=>set('package_id',v)} required><SelectTrigger id="r-paket"><SelectValue placeholder="Pilih paket" /></SelectTrigger><SelectContent>{packages.map((p:any)=><SelectItem key={p.id} value={String(p.id)}>{p.nama_paket}</SelectItem>)}</SelectContent></Select></div>
          <div className="space-y-1.5"><Label htmlFor="r-router">Router</Label><Select value={form.router_id||undefined} onValueChange={v=>{ set('router_id',v); loadSecrets(v); }}><SelectTrigger id="r-router"><SelectValue placeholder="Pilih router (opsional)" /></SelectTrigger><SelectContent>{routers.map((r:any)=><SelectItem key={r.id} value={String(r.id)}>{r.lokasi_site||r.ip_address}</SelectItem>)}</SelectContent></Select></div>
          <div className="space-y-1.5">
            <Label htmlFor="r-pppoe">ID Pelanggan</Label>
            <div className="flex gap-2">
              <Input id="r-pppoe" value={form.username_pppoe} onChange={e=>set('username_pppoe',e.target.value)} placeholder="Kosong = otomatis / pilih dari MikroTik" list="pppoe-list" />
              <Button type="button" variant="outline" size="icon" title="Muat secret dari MikroTik" aria-label="Muat secret dari MikroTik" disabled={loadingSecrets||!form.router_id} onClick={()=>loadSecrets(form.router_id)}>{loadingSecrets?<Loader2 className="animate-spin h-4 w-4"/>:<RefreshCw className="h-4 w-4"/>}</Button>
            </div>
            <datalist id="pppoe-list">{secrets.map((s:any)=><option key={s.name} value={s.name}>{s.profile}</option>)}</datalist>
            {secrets.length?<p className="text-xs text-muted-foreground">{secrets.length} secret termuat dari MikroTik — pilih yang sudah ada, atau kosongkan agar sistem membuat secret baru saat registrasi.</p>:null}
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="r-foto">Foto Rumah Pelanggan <span className="font-normal text-muted-foreground">(opsional)</span></Label>
            <Input id="r-foto" type="file" accept="image/png,image/jpeg,image/gif,image/webp" onChange={pilihFoto} />
            <p className="text-xs text-muted-foreground">PNG/JPG/GIF/WebP, maks 5 MB. Boleh dikosongkan.</p>
            {fotoPreview ? <div className="flex items-center gap-3 pt-1"><img src={fotoPreview} alt="Preview foto rumah" className="h-20 w-28 rounded-md border object-cover" /><Button type="button" size="sm" variant="outline" onClick={() => { setFoto(null); setFotoPreview(''); const el = document.getElementById('r-foto') as HTMLInputElement | null; if (el) el.value = ''; }}>Hapus foto</Button></div> : null}
          </div>
          <p className="text-xs text-muted-foreground sm:col-span-2">ID Pelanggan adalah username PPPoE di MikroTik, dan password PPPoE-nya sama dengan ID tersebut. Kosongkan ID bila ingin dibuat otomatis dengan format tahunbulantanggaljammenitdetik (mis. 20261224133009); passwordnya mengikuti ID itu. Bila secret sudah ada di MikroTik, password lamanya tidak diubah.</p>
          <div className="flex gap-2 sm:col-span-2 pt-2"><Button type="submit" disabled={busy}>{busy?<Loader2 className="animate-spin"/>:null}Tambah Pelanggan</Button></div>
        </form>
      </CardContent>
    </Card>
  );
}
