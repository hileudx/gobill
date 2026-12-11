'use client';
// @ts-nocheck
import * as React from 'react';
import { toast } from 'sonner';
import { Eye, Trash2, MonitorSmartphone } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from '@/components/ui/alert-dialog';
import { useAction } from '@/components/shared/ui';

export default function CustomerActions({ row, routers, packages }: any) {
  const { pending, run } = useAction();
  const [delOpen, setDelOpen] = React.useState(false);
  const [pendingRemote, setPendingRemote] = React.useState(false);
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
      <Button size="icon-sm" variant="outline" asChild title="Detail pelanggan"><a href={'/customers/' + row.id}><Eye className="h-4 w-4" /></a></Button>
      <Button size="icon-sm" variant="outline" title="Remote modem pelanggan" onClick={remote} disabled={pendingRemote}><MonitorSmartphone className="h-4 w-4" /></Button>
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
