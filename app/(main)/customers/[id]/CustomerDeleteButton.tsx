'use client';
// @ts-nocheck
import * as React from 'react';
import { toast } from 'sonner';
import { useRouter } from 'next/navigation';
import { Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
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
    <Card>
      <CardHeader><CardTitle>Hapus Pelanggan</CardTitle><CardDescription>{row.nama_pelanggan} ({row.pppoe_username || '-'}) akan dihapus permanen beserta tagihannya.</CardDescription></CardHeader>
      <CardContent>
        <AlertDialog open={open} onOpenChange={setOpen}>
          <AlertDialogTrigger asChild><Button type="button" variant="destructive" className="w-full" disabled={busy}><Trash2 className="mr-2 h-4 w-4" />Hapus Pelanggan</Button></AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader><AlertDialogTitle>Hapus pelanggan?</AlertDialogTitle><AlertDialogDescription>Pelanggan {row.nama_pelanggan} akan dihapus permanen beserta tagihannya.</AlertDialogDescription></AlertDialogHeader>
            <AlertDialogFooter><AlertDialogCancel>Batal</AlertDialogCancel><AlertDialogAction onClick={del} disabled={busy}>Hapus</AlertDialogAction></AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </CardContent>
    </Card>
  );
}
