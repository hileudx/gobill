'use client';
// @ts-nocheck
import * as React from 'react';
import { toast } from 'sonner';
import { Pencil, Trash2, MonitorSmartphone } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from '@/components/ui/alert-dialog';
import { apiPost, useAction } from '@/components/shared/ui';

export default function CustomerActions({ row, routers, packages }: any) {
  const { pending, run } = useAction();
  const [open, setOpen] = React.useState(false);
  const [delOpen, setDelOpen] = React.useState(false);
  const [pendingRemote, setPendingRemote] = React.useState(false);
  const [fotoBaru, setFotoBaru] = React.useState<File | null>(null);
  const [fotoPreview, setFotoPreview] = React.useState('');
  const [form, setForm] = React.useState({ name: row.nama_pelanggan||'', address: row.alamat||'', phone: row.whatsapp||'', router_id: row.router_id?String(row.router_id):'', package_id: row.package_id?String(row.package_id):'', status: row.status||'aktif' });
  const set = (k:string,v:string)=>setForm((f:any)=>({...f,[k]:v}));
  function pilihFoto(e: any) { const file = e.target.files?.[0] || null; setFotoBaru(file); if (fotoPreview) URL.revokeObjectURL(fotoPreview); setFotoPreview(file ? URL.createObjectURL(file) : ''); }
  const fotoTampil = fotoPreview || row.foto_rumah || '';
  async function save(e:any){
    e.preventDefault();
    const ok = await run(async () => {
      if (fotoBaru) {
        const fd = new FormData();
        fd.append('id', String(row.id)); fd.append('name', form.name); fd.append('address', form.address||''); fd.append('phone', form.phone||'');
        if (form.router_id) fd.append('router_id', String(form.router_id));
        fd.append('package_id', String(form.package_id||'')); fd.append('status', form.status||'aktif'); fd.append('foto_rumah', fotoBaru);
        const res = await fetch('/api/customers', { method: 'POST', body: fd });
        return { ok: res.ok, data: await res.json().catch(() => ({})) };
      }
      return apiPost('/api/customers', { ...form, id: row.id });
    });
    if (ok) { setOpen(false); setFotoBaru(null); setFotoPreview(''); }
  }
  async function del(){ setDelOpen(false); await run(async()=>{ const r=await fetch(`/api/customers/${row.id}`,{method:'DELETE'}); return { ok:r.ok, data: await r.json().catch(()=>({})) }; }); }
  async function remote(){
    if(row.status_koneksi!=='online'){ toast.warning('Pelanggan sedang offline — remote tidak tersedia.'); return; }
    setPendingRemote(true);
    try{
      const res=await fetch('/api/remote_customer',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({customer_id:row.id})});
      const d=await res.json().catch(()=>({}));
      if(!res.ok||d.success===false){ toast.error(d.message||'Gagal remote'); }
      else { toast.success(d.message); if(d.url) window.open(d.url,'_blank'); }
    }catch{ toast.error('Gagal menghubungi server'); } finally{ setPendingRemote(false); }
  }
  return (
    <div className="flex items-center justify-end gap-1">
      <Button size="icon-sm" variant="outline" title="Remote modem pelanggan" onClick={remote} disabled={pendingRemote}><MonitorSmartphone className="h-4 w-4" /></Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger asChild><Button size="icon-sm" variant="outline" title="Ubah"><Pencil className="h-4 w-4" /></Button></DialogTrigger>
        <DialogContent>
          <DialogHeader><DialogTitle>Ubah Pelanggan</DialogTitle><DialogDescription>{row.nama_pelanggan} ({row.pppoe_username||'-'})</DialogDescription></DialogHeader>
          <form onSubmit={save} className="space-y-3">
            <div className="space-y-1.5"><Label htmlFor="ce-name">Nama</Label><Input id="ce-name" value={form.name} onChange={e=>set('name',e.target.value)} required /></div>
            <div className="space-y-1.5"><Label htmlFor="ce-address">Alamat</Label><Input id="ce-address" value={form.address} onChange={e=>set('address',e.target.value)} /></div>
            <div className="space-y-1.5"><Label htmlFor="ce-phone">WhatsApp</Label><Input id="ce-phone" value={form.phone} onChange={e=>set('phone',e.target.value)} /></div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5"><Label>Router</Label><Select value={form.router_id||undefined} onValueChange={v=>set('router_id',v)}><SelectTrigger><SelectValue placeholder="Pilih router" /></SelectTrigger><SelectContent>{routers.map((r:any)=><SelectItem key={r.id} value={String(r.id)}>{r.lokasi_site||r.ip_address}</SelectItem>)}</SelectContent></Select></div>
              <div className="space-y-1.5"><Label>Paket</Label><Select value={form.package_id||undefined} onValueChange={v=>set('package_id',v)}><SelectTrigger><SelectValue placeholder="Pilih paket" /></SelectTrigger><SelectContent>{packages.map((p:any)=><SelectItem key={p.id} value={String(p.id)}>{p.nama_paket}</SelectItem>)}</SelectContent></Select></div>
            </div>
            <div className="space-y-1.5"><Label>Status</Label><Select value={form.status} onValueChange={v=>set('status',v)}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="aktif">Aktif</SelectItem><SelectItem value="isolir">Isolir</SelectItem></SelectContent></Select></div>
            <div className="space-y-1.5">
              <Label htmlFor={'ce-foto-' + row.id}>Foto Rumah Pelanggan <span className="font-normal text-muted-foreground">(opsional)</span></Label>
              {fotoTampil ? <div className="flex items-center gap-3">{/* eslint-disable-next-line @next/next/no-img-element */}<img src={fotoTampil} alt={'Foto rumah ' + row.nama_pelanggan} className="h-24 w-36 rounded-md border object-cover" />{fotoBaru ? <Button type="button" size="sm" variant="outline" onClick={() => { setFotoBaru(null); setFotoPreview(''); const el = document.getElementById('ce-foto-' + row.id) as HTMLInputElement | null; if (el) el.value = ''; }}>Urungkan ganti foto</Button> : <span className="text-xs text-muted-foreground">Foto saat ini. Pilih file baru untuk mengganti.</span>}</div> : null}
              <Input id={'ce-foto-' + row.id} type="file" accept="image/png,image/jpeg,image/gif,image/webp" onChange={pilihFoto} />
              <p className="text-xs text-muted-foreground">{row.foto_rumah ? 'PNG/JPG/GIF/WebP, maks 5 MB. Kosongkan bila tidak mengganti foto.' : 'PNG/JPG/GIF/WebP, maks 5 MB. Boleh dikosongkan.'}</p>
            </div>
            <DialogFooter><Button type="button" variant="outline" onClick={()=>setOpen(false)}>Batal</Button><Button type="submit" disabled={pending}>Simpan</Button></DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <AlertDialog open={delOpen} onOpenChange={setDelOpen}>
        <AlertDialogTrigger asChild><Button size="icon-sm" variant="outline" title="Hapus"><Trash2 className="h-4 w-4 text-destructive" /></Button></AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader><AlertDialogTitle>Hapus pelanggan?</AlertDialogTitle><AlertDialogDescription>Pelanggan {row.nama_pelanggan} akan dihapus permanen beserta tagihannya.</AlertDialogDescription></AlertDialogHeader>
          <AlertDialogFooter><AlertDialogCancel>Batal</AlertDialogCancel><AlertDialogAction onClick={del}>Hapus</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
