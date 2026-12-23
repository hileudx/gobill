"use client";
// @ts-nocheck
import { apiFetch } from '@/lib/client/api';
import * as React from 'react';
import { toast } from 'sonner';
import { MonitorSmartphone } from 'lucide-react';
import { Button } from '@/components/ui/button';

export default function CustomerRemoteButton({ row }: any) {
  const [pendingRemote, setPendingRemote] = React.useState(false);
  const [activeRouter, setActiveRouter] = React.useState(null);
  async function remote() {
    if (row.status_koneksi !== 'online') { toast.warning('Pelanggan sedang offline — remote tidak tersedia.'); return; }
    setPendingRemote(true);
    try {
      const res = await apiFetch('/api/remote_customer', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ customer_id: row.id }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || d.success === false) { toast.error(d.message || 'Gagal remote'); }
      else { toast.success(d.message); setActiveRouter(d.router_id || null); if (d.url) window.open(d.url, '_blank', 'noopener,noreferrer'); }
    } catch { toast.error('Gagal menghubungi server'); } finally { setPendingRemote(false); }
  }
  async function release() {
    try {
      const res = await apiFetch('/api/remote_release', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ router_id: activeRouter }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || d.success === false) { toast.error(d.message || 'Gagal melepas remote'); }
      else { toast.success(d.message); setActiveRouter(null); }
    } catch { toast.error('Gagal menghubungi server'); }
  }
  return (
    <div className="flex items-center gap-1.5"><Button type="button" variant="outline" size="sm" className="shrink-0" title="Remote modem pelanggan" onClick={remote} disabled={pendingRemote}><MonitorSmartphone className="mr-1.5 h-3.5 w-3.5" />{pendingRemote ? 'Menghubungkan…' : 'Remote Pelanggan'}</Button>{activeRouter ? <Button type="button" variant="ghost" size="sm" className="shrink-0" title="Selesai remote: lepas lock dan matikan rule NAT" onClick={release}>Selesai Remote</Button> : null}</div>
  );
}
