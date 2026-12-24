"use client";
// @ts-nocheck
import { apiFetch } from '@/lib/client/api';
import * as React from 'react';
import { toast } from 'sonner';
import { Pencil, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { apiPost } from '@/components/shared/ui';
import { refreshPage } from '@/lib/refresh';

export default function CustomerEditForm({ row, routers, packages }: any) {
  const [open, setOpen] = React.useState(false);
  const [form, setForm] = React.useState({ name: row.nama_pelanggan || '', address: row.alamat || '', phone: row.whatsapp || '', username_pppoe: row.pppoe_username || '', router_id: row.router_id ? String(row.router_id) : '', package_id: row.package_id ? String(row.package_id) : '', status: row.status || 'aktif' });
  const [fotoBaru, setFotoBaru] = React.useState<File | null>(null);
  const [fotoPreview, setFotoPreview] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [confirmIsolir, setConfirmIsolir] = React.useState(false);
  const fotoInputRef = React.useRef<HTMLInputElement | null>(null);
  const set = (k: string, v: string) => setForm((f: any) => ({ ...f, [k]: v }));
  function resetForm() {
    setForm({ name: row.nama_pelanggan || '', address: row.alamat || '', phone: row.whatsapp || '', username_pppoe: row.pppoe_username || '', router_id: row.router_id ? String(row.router_id) : '', package_id: row.package_id ? String(row.package_id) : '', status: row.status || 'aktif' });
    if (fotoPreview) URL.revokeObjectURL(fotoPreview);
    setFotoBaru(null);
    setFotoPreview('');
    if (fotoInputRef.current) fotoInputRef.current.value = '';
  }
  function changeOpen(o: boolean) {
    if (busy) return;
    if (!o) resetForm();
    setOpen(o);
  }
  function pilihFoto(e: any) {
    const file = e.target.files?.[0] || null;
    setFotoBaru(file);
    if (fotoPreview) URL.revokeObjectURL(fotoPreview);
    setFotoPreview(file ? URL.createObjectURL(file) : '');
  }
  const fotoTampil = fotoPreview || row.foto_rumah || '';

  // Mengisolir pelanggan yang sebelumnya aktif wajib dikonfirmasi dulu:
  // dialog menyebut nama pelanggan dan akibat koneksinya diputus.
  function onSubmit(e: any) {
    e.preventDefault();
    if (form.status === 'isolir' && row.status !== 'isolir') { setConfirmIsolir(true); return; }
    void save();
  }

  async function save() {
    setBusy(true);
    try {
      if (fotoBaru) {
        const fd = new FormData();
        fd.append('id', String(row.id));
        fd.append('name', form.name);
        fd.append('address', form.address || '');
        fd.append('phone', form.phone || '');
        fd.append('username_pppoe', form.username_pppoe || '');
        if (form.router_id) fd.append('router_id', String(form.router_id));
        fd.append('package_id', String(form.package_id || ''));
        fd.append('status', form.status || 'aktif');
        fd.append('foto_rumah', fotoBaru);
        const res = await apiFetch('/api/customers', { method: 'POST', body: fd });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || data.success === false) { toast.error(data.message || 'Gagal menyimpan'); return; }
        toast.success(data.message || 'Pelanggan berhasil diubah.');
      } else {
        const { ok, data } = await apiPost('/api/customers', { ...form, id: row.id });
        if (!ok || data.success === false) { toast.error(data.message || 'Gagal menyimpan'); return; }
        toast.success(data.message || 'Pelanggan berhasil diubah.');
      }
      refreshPage();
      setConfirmIsolir(false);
      setOpen(false);
    } catch {
      toast.error('Gagal menghubungi server');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" size="sm" className="shrink-0">
          <Pencil className="mr-1.5 h-3.5 w-3.5" />Edit
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Edit Pelanggan — {row.nama_pelanggan}</DialogTitle>
          <DialogDescription>Ubah data pelanggan, koneksi, paket, dan foto rumah.</DialogDescription>
        </DialogHeader>
        <form onSubmit={onSubmit} className="space-y-4">
          <div className="space-y-1.5"><Label htmlFor="ce-name">Nama</Label><Input id="ce-name" value={form.name} onChange={e => set('name', e.target.value)} required /></div>
          <div className="space-y-1.5"><Label htmlFor="ce-address">Alamat</Label><Input id="ce-address" value={form.address} onChange={e => set('address', e.target.value)} /></div>
          <div className="space-y-1.5"><Label htmlFor="ce-phone">WhatsApp</Label><Input id="ce-phone" value={form.phone} onChange={e => set('phone', e.target.value)} /></div>
          <div className="space-y-1.5"><Label htmlFor="ce-pppoe">ID Pelanggan / Username PPPoE</Label><Input id="ce-pppoe" value={form.username_pppoe} onChange={e => set('username_pppoe', e.target.value)} /></div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5"><Label>Router</Label><Select value={form.router_id || undefined} onValueChange={v => set('router_id', v)}><SelectTrigger><SelectValue placeholder="Pilih router" /></SelectTrigger><SelectContent>{routers.map((r: any) => <SelectItem key={r.id} value={String(r.id)}>{r.lokasi_site || r.ip_address}</SelectItem>)}</SelectContent></Select></div>
            <div className="space-y-1.5"><Label>Paket</Label><Select value={form.package_id || undefined} onValueChange={v => set('package_id', v)}><SelectTrigger><SelectValue placeholder="Pilih paket" /></SelectTrigger><SelectContent>{packages.map((p: any) => <SelectItem key={p.id} value={String(p.id)}>{p.nama_paket}</SelectItem>)}</SelectContent></Select></div>
          </div>
          <div className="space-y-1.5"><Label>Status</Label><Select value={form.status} onValueChange={v => set('status', v)}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="aktif">Aktif</SelectItem><SelectItem value="isolir">Isolir</SelectItem></SelectContent></Select></div>
          <div className="space-y-1.5">
            <Label htmlFor="ce-foto">Foto Rumah Pelanggan <span className="font-normal text-muted-foreground">(opsional)</span></Label>
            {fotoTampil ? <div className="flex items-center gap-3"><img src={fotoTampil} alt={'Foto rumah ' + row.nama_pelanggan} className="h-24 w-36 rounded-md border object-cover" />{fotoBaru ? <Button type="button" size="sm" variant="outline" onClick={() => { if (fotoPreview) URL.revokeObjectURL(fotoPreview); setFotoBaru(null); setFotoPreview(''); if (fotoInputRef.current) fotoInputRef.current.value = ''; }}>Urungkan ganti foto</Button> : <span className="text-xs text-muted-foreground">Foto saat ini. Pilih file baru untuk mengganti.</span>}</div> : null}
            <Input id="ce-foto" ref={fotoInputRef} type="file" accept="image/png,image/jpeg,image/gif,image/webp" onChange={pilihFoto} />
            <p className="text-xs text-muted-foreground">{row.foto_rumah ? 'PNG/JPG/GIF/WebP, maks 5 MB. Kosongkan bila tidak mengganti foto.' : 'PNG/JPG/GIF/WebP, maks 5 MB. Boleh dikosongkan.'}</p>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => changeOpen(false)} disabled={busy}>Batal</Button>
            <Button type="submit" disabled={busy}>{busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}Simpan Perubahan</Button>
          </DialogFooter>
        </form>
        <Dialog open={confirmIsolir} onOpenChange={(o: boolean) => { if (!busy) setConfirmIsolir(o); }}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Isolir Pelanggan?</DialogTitle>
              <DialogDescription>
                Pelanggan <b>{row.nama_pelanggan}</b> akan diisolir: secret PPPoE-nya dinonaktifkan di MikroTik
                dan koneksi internetnya diputus sampai statusnya diaktifkan kembali. Perubahan lain pada form ini
                juga ikut disimpan.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button type="button" variant="outline" disabled={busy} onClick={() => setConfirmIsolir(false)}>Batal</Button>
              <Button type="button" variant="destructive" disabled={busy} onClick={() => void save()}>
                {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}Ya, Isolir {row.nama_pelanggan}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </DialogContent>
    </Dialog>
  );
}
