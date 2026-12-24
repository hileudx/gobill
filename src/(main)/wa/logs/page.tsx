"use client";
// @ts-nocheck
import { apiFetch } from '@/lib/client/api';
import * as React from 'react';
import { toast } from 'sonner';
import { RotateCcw } from 'lucide-react';
import { useSearchParams } from '@/lib/router';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import Pagination from '@/components/shared/Pagination';
import CustomerNameLink from '@/components/shared/CustomerNameLink';
import { labelPesanGateway, labelStatusWa, labelTipeWa } from '@/lib/client/labels';
import { formatTanggalWaktu } from '@/lib/client/format';

const TIPE_OPTIONS = [
  { v: '', l: 'Semua tipe' },
  { v: 'tagihan', l: 'Tagihan' },
  { v: 'reminder', l: 'Pengingat' },
  { v: 'kwitansi', l: 'Kwitansi' },
  { v: 'aktivasi', l: 'Aktivasi' },
  { v: 'tes', l: 'Tes' },
  { v: 'manual', l: 'Manual' },
];

function Inner() {
  const sp = useSearchParams()[0];
  const q = sp?.get('q') || ''; const status = sp?.get('status') || ''; const tipe = sp?.get('tipe') || '';
  const page = Number(sp?.get('page') || '1') || 1;
  const [d, setD] = React.useState<any>(null);
  const [err, setErr] = React.useState('');
  const [pending, setPending] = React.useState<number | null>(null);
  const [qInput, setQInput] = React.useState(q);
  React.useEffect(() => { setQInput(q); }, [q]);

  const key = [q, status, tipe, page].join('|');
  const load = React.useCallback(() => {
    const qs = new URLSearchParams();
    if (q) qs.set('q', q); if (status) qs.set('status', status); if (tipe) qs.set('tipe', tipe);
    qs.set('page', String(page));
    apiFetch('/api/wa/logs/data?' + qs.toString(), { credentials: 'same-origin' }).then(async r => {
      const j = await r.json().catch(() => ({}));
      if (r.status === 401) { window.location.replace('/login'); return; }
      if (r.status === 403) { window.location.replace('/dashboard'); return; }
      if (!j.success) { setErr(j.message || 'Gagal memuat data.'); return; }
      setErr(''); setD(j);
    }).catch(() => setErr('Tidak dapat menghubungi server.'));
  }, [key]);
  React.useEffect(() => { load(); }, [load]);

  async function resend(r: any) {
    if (pending !== null) return;
    setPending(r.id);
    try {
      const res = await apiFetch('/api/wa/logs/resend', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: r.id }) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok || j.success === false) { toast.error(j.message || 'Gagal kirim ulang.'); }
      else { toast.success(j.message || 'Pesan terkirim ulang.'); load(); }
    } catch { toast.error('Gagal menghubungi server.'); } finally { setPending(null); }
  }

  const logs = d?.rows || [];
  const total = d?.total || 0; const perPage = d?.perPage || 25; const cur = d?.page || page;
  const adaFilter = !!(q || status || tipe);
  const selectCls = "flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm";
  return (
    <div className="stagger space-y-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">WhatsApp</p>
        <h1 className="text-xl font-semibold sm:text-2xl">Log Pengiriman WA</h1>
        <p className="text-sm text-muted-foreground">{d ? `${total} log${adaFilter ? ' sesuai filter' : ''}` : 'Memuat…'}</p>
      </div>
      {err ? <p className="text-sm text-destructive">{err}</p> : null}
      <form method="get" action="/wa" className="flex flex-wrap items-end gap-2">
        <input type="hidden" name="tab" value="log" />
        <div className="min-w-[200px] flex-1 space-y-1"><Label htmlFor="walog-q">Cari</Label><Input id="walog-q" name="q" value={qInput} onChange={(e: any) => setQInput(e.target.value)} placeholder="Nama pelanggan / nomor WA" /></div>
        <div className="w-[160px] space-y-1"><Label htmlFor="walog-status">Status</Label>
          <select id="walog-status" name="status" defaultValue={status} className={selectCls}>
            <option value="">Semua status</option><option value="terkirim">Terkirim</option><option value="gagal">Gagal</option>
          </select></div>
        <div className="w-[160px] space-y-1"><Label htmlFor="walog-tipe">Tipe</Label>
          <select id="walog-tipe" name="tipe" defaultValue={tipe} className={selectCls}>
            {TIPE_OPTIONS.map(o => <option key={o.v} value={o.v}>{o.l}</option>)}
          </select></div>
        <Button type="submit" size="sm">Terapkan</Button>
        {adaFilter ? <a className="text-sm underline" href="/wa?tab=log">Reset</a> : null}
      </form>
      <Card>
        <CardHeader><CardTitle>Log WA</CardTitle><CardDescription>Status terkirim/gagal per pesan</CardDescription></CardHeader>
        <CardContent>
          {!d && !err ? <p className="text-sm text-muted-foreground">Memuat…</p> : logs.length === 0 ? <p className="text-sm text-muted-foreground">{adaFilter ? 'Tidak ada log yang cocok dengan filter/pencarian ini.' : 'Belum ada log.'}</p> : (
            <div className="overflow-x-auto"><Table>
              <TableHeader><TableRow><TableHead>Waktu</TableHead><TableHead>Tipe</TableHead><TableHead>Pelanggan</TableHead><TableHead>Tujuan</TableHead><TableHead>Status</TableHead><TableHead>Pesan</TableHead><TableHead>Aksi</TableHead></TableRow></TableHeader>
              <TableBody>
                {logs.map((r: any) => (
                  <TableRow key={r.id}>
                    <TableCell className="whitespace-nowrap text-xs">{formatTanggalWaktu(r.created_at)}</TableCell>
                    <TableCell>{labelTipeWa(r.tipe)}</TableCell>
                    <TableCell>{r.nama_pelanggan?<CustomerNameLink id={r.customer_id} name={r.nama_pelanggan}/>:'-'}</TableCell>
                    <TableCell className="font-mono text-xs">{r.target || '-'}</TableCell>
                    <TableCell>{r.status === 'terkirim' ? <Badge>Terkirim</Badge> : <Badge variant="destructive">{labelStatusWa(r.status)}</Badge>}</TableCell>
                    <TableCell className="max-w-md"><div className="line-clamp-2 text-xs">{r.pesan}</div>{r.respon ? <div className="line-clamp-1 text-xs text-muted-foreground">{labelPesanGateway(r.respon)}</div> : null}</TableCell>
                    <TableCell>{r.status === 'terkirim' ? <span className="text-xs text-muted-foreground">—</span> : <Button type="button" size="sm" variant="outline" title="Kirim ulang pesan yang gagal ini" disabled={pending !== null} onClick={() => resend(r)}><RotateCcw className="mr-1.5 h-3.5 w-3.5" />{pending === r.id ? 'Mengirim…' : 'Kirim ulang'}</Button>}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table></div>
          )}
          <Pagination basePath="/wa" params={{ tab: 'log', ...(q ? { q } : {}), ...(status ? { status } : {}), ...(tipe ? { tipe } : {}) }} page={cur} perPage={perPage} total={total} />
        </CardContent>
      </Card>
    </div>
  );
}
export default function Page() { return <React.Suspense fallback={<p className="text-sm text-muted-foreground">Memuat…</p>}><Inner /></React.Suspense>; }
