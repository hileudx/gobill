'use client';
// @ts-nocheck
import * as React from 'react';
import { toast } from 'sonner';
import { useRouter } from 'next/navigation';
import { Pencil, X, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { apiPost } from '@/components/shared/ui';

export default function CustomerEditForm({ row, routers, packages }: any) {
  const router = useRouter();
  const [editing, setEditing] = React.useState(false);
  const [form, setForm] = React.useState({ name: row.nama_pelanggan || '', address: row.alamat || '', phone: row.whatsapp || '', router_id: row.router_id ? String(row.router_id) : '', package_id: row.package_id ? String(row.package_id) : '', status: row.status || 'aktif' });
  const [fotoBaru, setFotoBaru] = React.useState<File | null>(null);
  const [fotoPreview, setFotoPreview] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const set = (k: string, v: string) => setForm((f: any) => ({ ...f, [k]: v }));
  function pilihFoto(e: any) {
    const file = e.target.files?.[0] || null;
    setFotoBaru(file);
    if (fotoPreview) URL.revokeObjectURL(fotoPreview);
    setFotoPreview(file ? URL.createObjectURL(file) : '');
  }
  const fotoTampil = fotoPreview || row.foto_rumah || '';

  async function save(e: any) {
    e.preventDefault();
    setBusy(true);
    try {
      if (fotoBaru) {
        const fd = new FormData();
        fd.append('id', String(row.id));
        fd.append('name', form.name);
        fd.append('address', form.address || '');
        fd.append('phone', form.phone || '');
        if (form.router_id) fd.append('router_id', String(form.router_id));
        fd.append('package_id', String(form.package_id || ''));
        fd.append('status', form.status || 'aktif');
        fd.append('foto_rumah', fotoBaru);
        const res = await fetch('/api/customers', { method: 'POST', body: fd });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || data.success === false) { toast.error(data.message || 'Gagal menyimpan'); return; }
        toast.success(data.message || 'Pelanggan berhasil diubah.');
      } else {
        const { ok, data } = await apiPost('/api/customers', { ...form, id: row.id });
        if (!ok || data.success === false) { toast.error(data.message || 'Gagal menyimpan'); return; }
        toast.success(data.message || 'Pelanggan berhasil diubah.');
      }
      router.refresh();
      setEditing(false);
    } catch {
      toast.error('Gagal menghubungi server');
    } finally {
      setBusy(false);
    }
  }

  if (!editing) {
    return (
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="text-sm font-medium">Ubah pelanggan</p>
          <p className="truncate text-xs text-muted-foreground">{row.nama_pelanggan} ({row.pppoe_username || '-'})</p>
        </div>
        <Button type="button" variant="outline" size="sm" className="shrink-0" onClick={() => setEditing(true)}><Pencil className="mr-1.5 h-3.5 w-3.5" />Edit</Button>
      </div>
    );
  }

  return (
    <div>
      <div className="mb-3 flex items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="text-sm font-medium">Ubah pelanggan</p>
          <p className="truncate text-xs text-muted-foreground">{row.nama_pelanggan} ({row.pppoe_username || '-'})</p>
        </div>
        <Button type="button" variant="ghost" size="sm" className="shrink-0" onClick={() => { setEditing(false); setForm({ name: row.nama_pelanggan || '', address: row.alamat || '', phone: row.whatsapp || '', router_id: row.router_id ? String(row.router_id) : '', package_id: row.package_id ? String(row.package_id) : '', status: row.status || 'aktif' }); setFotoBaru(null); setFotoPreview(''); const el = document.getElementById('ce-foto') as HTMLInputElement | null; if (el) el.value = ''; }}><X className="mr-1.5 h-3.5 w-3.5" />Batal</Button>
      </div>
        <form onSubmit={save} className="space-y-3">
          <div className="space-y-1.5"><Label htmlFor="ce-name">Nama</Label><Input id="ce-name" value={form.name} onChange={e => set('name', e.target.value)} required /></div>
          <div className="space-y-1.5"><Label htmlFor="ce-address">Alamat</Label><Input id="ce-address" value={form.address} onChange={e => set('address', e.target.value)} /></div>
          <div className="space-y-1.5"><Label htmlFor="ce-phone">WhatsApp</Label><Input id="ce-phone" value={form.phone} onChange={e => set('phone', e.target.value)} /></div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5"><Label>Router</Label><Select value={form.router_id || undefined} onValueChange={v => set('router_id', v)}><SelectTrigger><SelectValue placeholder="Pilih router" /></SelectTrigger><SelectContent>{routers.map((r: any) => <SelectItem key={r.id} value={String(r.id)}>{r.lokasi_site || r.ip_address}</SelectItem>)}</SelectContent></Select></div>
            <div className="space-y-1.5"><Label>Paket</Label><Select value={form.package_id || undefined} onValueChange={v => set('package_id', v)}><SelectTrigger><SelectValue placeholder="Pilih paket" /></SelectTrigger><SelectContent>{packages.map((p: any) => <SelectItem key={p.id} value={String(p.id)}>{p.nama_paket}</SelectItem>)}</SelectContent></Select></div>
          </div>
          <div className="space-y-1.5"><Label>Status</Label><Select value={form.status} onValueChange={v => set('status', v)}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="aktif">Aktif</SelectItem><SelectItem value="isolir">Isolir</SelectItem></SelectContent></Select></div>
          <div className="space-y-1.5">
            <Label htmlFor="ce-foto">Foto Rumah Pelanggan <span className="font-normal text-muted-foreground">(opsional)</span></Label>
            {fotoTampil ? <div className="flex items-center gap-3">{/* eslint-disable-next-line @next/next/no-img-element */}<img src={fotoTampil} alt={'Foto rumah ' + row.nama_pelanggan} className="h-24 w-36 rounded-md border object-cover" />{fotoBaru ? <Button type="button" size="sm" variant="outline" onClick={() => { setFotoBaru(null); setFotoPreview(''); const el = document.getElementById('ce-foto') as HTMLInputElement | null; if (el) el.value = ''; }}>Urungkan ganti foto</Button> : <span className="text-xs text-muted-foreground">Foto saat ini. Pilih file baru untuk mengganti.</span>}</div> : null}
            <Input id="ce-foto" type="file" accept="image/png,image/jpeg,image/gif,image/webp" onChange={pilihFoto} />
            <p className="text-xs text-muted-foreground">{row.foto_rumah ? 'PNG/JPG/GIF/WebP, maks 5 MB. Kosongkan bila tidak mengganti foto.' : 'PNG/JPG/GIF/WebP, maks 5 MB. Boleh dikosongkan.'}</p>
          </div>
          <div className="flex gap-2">
            <Button type="submit" disabled={busy} className="flex-1">{busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}Simpan Perubahan</Button>
          </div>
        </form>
    </div>
  );
}
