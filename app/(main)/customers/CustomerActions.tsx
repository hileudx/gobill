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
  const [form, setForm] = React.useState({ name: row.nama_pelanggan||'', address: row.alamat||'', phone: row.whatsapp||'', router_id: row.router_id?String(row.router_id):'', package_id: row.package_id?String(row.package_id):'', status: row.status||'aktif' });
  const set = (k:string,v:string)=>setForm((f:any)=>({...f,[k]:v}));
  async function save(e:any){ e.preventDefault(); const ok = await run(()=>apiPost('/api/customers',{...form,id:row.id})); if(ok) setOpen(false); }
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
