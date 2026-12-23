"use client";
// @ts-nocheck
import { apiFetch } from '@/lib/client/api';
import * as React from 'react';
import { toast } from 'sonner';
import { RotateCcw } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { labelPesanGateway, labelStatusWa, labelTipeWa } from '@/lib/client/labels';
import { formatTanggalWaktu } from '@/lib/client/format';

export default function Page() {
  const [d, setD] = React.useState<any>(null);
  const [err, setErr] = React.useState('');
  const [pending, setPending] = React.useState<number | null>(null);

  const load = React.useCallback(() => {
    apiFetch('/api/wa/logs/data', { credentials: 'same-origin' }).then(async r => {
      const j = await r.json().catch(() => ({}));
      if (r.status === 401) { window.location.replace('/login'); return; }
      if (r.status === 403) { window.location.replace('/dashboard'); return; }
      if (!j.success) { setErr(j.message || 'Gagal memuat data.'); return; }
      setD(j);
    }).catch(() => setErr('Tidak dapat menghubungi server.'));
  }, []);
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
  return (
    <div className="stagger space-y-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">WhatsApp</p>
        <h1 className="text-xl font-semibold sm:text-2xl">Log Pengiriman WA</h1>
        <p className="text-sm text-muted-foreground">100 pengiriman terakhir.</p>
      </div>
      {err ? <p className="text-sm text-destructive">{err}</p> : null}
      <Card>
        <CardHeader><CardTitle>Log WA</CardTitle><CardDescription>Status terkirim/gagal per pesan</CardDescription></CardHeader>
        <CardContent>
          {!d && !err ? <p className="text-sm text-muted-foreground">Memuat…</p> : logs.length === 0 ? <p className="text-sm text-muted-foreground">Belum ada log.</p> : (
            <div className="overflow-x-auto"><Table>
              <TableHeader><TableRow><TableHead>Waktu</TableHead><TableHead>Tipe</TableHead><TableHead>Pelanggan</TableHead><TableHead>Tujuan</TableHead><TableHead>Status</TableHead><TableHead>Pesan</TableHead><TableHead>Aksi</TableHead></TableRow></TableHeader>
              <TableBody>
                {logs.map((r: any) => (
                  <TableRow key={r.id}>
                    <TableCell className="whitespace-nowrap text-xs">{formatTanggalWaktu(r.created_at)}</TableCell>
                    <TableCell>{labelTipeWa(r.tipe)}</TableCell>
                    <TableCell>{r.nama_pelanggan || '-'}</TableCell>
                    <TableCell className="font-mono text-xs">{r.target || '-'}</TableCell>
                    <TableCell>{r.status === 'terkirim' ? <Badge>Terkirim</Badge> : <Badge variant="destructive">{labelStatusWa(r.status)}</Badge>}</TableCell>
                    <TableCell className="max-w-md"><div className="line-clamp-2 text-xs">{r.pesan}</div>{r.respon ? <div className="line-clamp-1 text-xs text-muted-foreground">{labelPesanGateway(r.respon)}</div> : null}</TableCell>
                    <TableCell>{r.status === 'terkirim' ? <span className="text-xs text-muted-foreground">—</span> : <Button type="button" size="sm" variant="outline" title="Kirim ulang pesan yang gagal ini" disabled={pending !== null} onClick={() => resend(r)}><RotateCcw className="mr-1.5 h-3.5 w-3.5" />{pending === r.id ? 'Mengirim…' : 'Kirim ulang'}</Button>}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table></div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
