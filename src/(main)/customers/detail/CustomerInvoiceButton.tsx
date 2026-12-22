"use client";
// @ts-nocheck
import { apiFetch } from '@/lib/client/api';
import * as React from 'react'; import { toast } from 'sonner';
import { ReceiptText } from 'lucide-react';
import { Button } from "@/components/ui/button"; import { Input } from "@/components/ui/input"; import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { refreshPage } from '@/lib/refresh';

function todayPlus(days:number){ const d=new Date(); d.setDate(d.getDate()+days); return d.toISOString().slice(0,10); }
function thisMonth(){ return new Date().toISOString().slice(0,7); }

// Aksi buat tagihan per pelanggan — endpoint yang sama dengan Buat tagihan massal
// (/api/inv_mass_generate) dengan customer_id terisi. Gate: invoices.mass.
export default function CustomerInvoiceButton({ row }: any) {
  const [can, setCan] = React.useState(false);
  const [open, setOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [periode, setPeriode] = React.useState(thisMonth());
  const [batas, setBatas] = React.useState(todayPlus(14));
  React.useEffect(() => {
    apiFetch('/api/me', { credentials: 'same-origin' })
      .then(r => r.json())
      .then(j => setCan((j?.permissions || []).includes('invoices.mass') || j?.user?.role === 'super_admin'))
      .catch(() => {});
  }, []);
  if (!can) return null;

  async function submit() {
    setBusy(true);
    try {
      const res = await apiFetch('/api/inv_mass_generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ customer_id: row.id, periode, batas_bayar: batas, scope: 'semua', wa: 0 }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || d.success === false) { toast.error(d.message || 'Gagal membuat tagihan'); return; }
      toast.success(d.message || 'Tagihan dibuat.');
      setOpen(false);
      refreshPage();
    } catch { toast.error('Gagal menghubungi server'); }
    finally { setBusy(false); }
  }

  return (
    <Dialog open={open} onOpenChange={(o: boolean) => { if (!busy) setOpen(o); }}>
      <Button type="button" variant="outline" size="sm" className="shrink-0" onClick={() => setOpen(true)}>
        <ReceiptText className="mr-1.5 h-3.5 w-3.5" />Buat Tagihan
      </Button>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Buat Tagihan — {row.nama_pelanggan}</DialogTitle>
          <DialogDescription>Tagihan dibuat untuk satu periode. Bila tagihan periode itu sudah ada, tidak dibuat ulang.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 py-2 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="ci-periode">Periode</Label>
            <Input id="ci-periode" type="month" value={periode} onChange={e => setPeriode(e.target.value)} required />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ci-batas">Jatuh Tempo</Label>
            <Input id="ci-batas" type="date" value={batas} onChange={e => setBatas(e.target.value)} required />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)} disabled={busy}>Batal</Button>
          <Button onClick={submit} disabled={busy || !periode || !batas}>{busy ? 'Memproses…' : 'Buat Tagihan'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
