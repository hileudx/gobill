'use client';
// @ts-nocheck
import * as React from 'react';
import { toast } from 'sonner';
import { useRouter } from 'next/navigation';
import { Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from '@/components/ui/alert-dialog';

export default function CustomerDeleteButton({ row }: any) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  async function del() {
    setBusy(true);
    try {
      const res = await fetch(`/api/customers/${row.id}`, { method: 'DELETE' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.success === false) { toast.error(data.message || 'Gagal menghapus'); return; }
      toast.success(data.message || 'Pelanggan dihapus.');
      router.push(row.status === 'isolir' ? '/customers?status=isolir' : '/customers?status=aktif');
      router.refresh();
    } catch {
      toast.error('Gagal menghubungi server');
    } finally {
      setBusy(false);
      setOpen(false);
    }
  }
  return (
    <div className="flex items-center justify-between gap-4 border-t pt-4">
      <div className="min-w-0">
        <p className="text-sm font-medium text-destructive">Hapus pelanggan</p>
        <p className="truncate text-xs text-muted-foreground">{row.nama_pelanggan} ({row.pppoe_username || '-'}) beserta tagihannya akan dihapus permanen.</p>
      </div>
      <AlertDialog open={open} onOpenChange={setOpen}>
        <AlertDialogTrigger asChild><Button type="button" variant="outline" size="sm" className="shrink-0 border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive" disabled={busy}><Trash2 className="mr-1.5 h-3.5 w-3.5" />Hapus</Button></AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader><AlertDialogTitle>Hapus pelanggan?</AlertDialogTitle><AlertDialogDescription>Pelanggan {row.nama_pelanggan} akan dihapus permanen beserta tagihannya.</AlertDialogDescription></AlertDialogHeader>
          <AlertDialogFooter><AlertDialogCancel>Batal</AlertDialogCancel><AlertDialogAction onClick={del} disabled={busy}>Hapus</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
