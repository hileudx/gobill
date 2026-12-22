"use client";
// @ts-nocheck
import { apiFetch } from '@/lib/client/api';
import * as React from 'react';
import { Link } from '@/lib/router';
import { UserCheck, UserX, Wifi, WifiOff, ArrowRight } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';

export default function DashboardPage() {
  const [d, setD] = React.useState<any>(null);
  const [err, setErr] = React.useState('');
  React.useEffect(() => {
    apiFetch('/api/dashboard', { credentials: 'same-origin' }).then(async (r) => {
      const j = await r.json().catch(() => ({}));
      if (r.status === 401) { window.location.replace('/login'); return; }
      if (!j.success) { setErr(j.message || 'Gagal memuat dashboard.'); return; }
      setD(j);
    }).catch(() => setErr('Tidak dapat menghubungi server.'));
  }, []);
  const cards = d ? [
    { label: 'Pelanggan Aktif', value: d.aktif ?? 0, hint: 'Berstatus aktif', icon: UserCheck, href: '/customers?status=aktif', bar: 'bg-chart-1', chip: 'bg-chart-1/10 text-chart-1' },
    { label: 'Pelanggan Isolir', value: d.isolir ?? 0, hint: 'Sedang terisolir', icon: UserX, href: '/customers?status=isolir', bar: 'bg-destructive', chip: 'bg-destructive/10 text-destructive' },
    { label: 'Online Sekarang', value: d.online ?? 0, hint: 'Terhubung ke MikroTik', icon: Wifi, href: '/customers?status=aktif&koneksi=online', bar: 'bg-chart-3', chip: 'bg-chart-3/10 text-chart-3' },
    { label: 'Offline (Aktif)', value: d.offlineAktif ?? 0, hint: 'Belum terhubung', icon: WifiOff, href: '/customers?status=aktif&koneksi=offline', bar: 'bg-chart-2', chip: 'bg-chart-2/10 text-chart-2' },
  ] : [];
  return (
    <div className="stagger space-y-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Overview</p>
        <h1 className="text-xl font-heading font-semibold sm:text-2xl">Dashboard</h1>
        <p className="text-sm text-muted-foreground">Ringkasan pelanggan dan koneksi.</p>
      </div>
      {err ? <p className="text-sm text-destructive">{err}</p> : null}
      {!d && !err ? <p className="text-sm text-muted-foreground">Memuat…</p> : null}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {cards.map((c) => {
          const Icon = c.icon;
          return (
            <Link key={c.label} to={c.href} className="group block">
              <Card className="card-lift relative overflow-hidden">
                <div className={'absolute inset-x-0 top-0 h-1 ' + c.bar} />
                <CardContent className="flex items-start justify-between gap-3 p-4 pt-5 sm:p-5 sm:pt-6">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-muted-foreground">{c.label}</p>
                    <div className="text-2xl font-bold tracking-tight break-words sm:text-3xl">{c.value}</div>
                    <p className="mt-2 flex items-center gap-1 text-xs text-muted-foreground">
                      <span className="truncate">{c.hint}</span>
                      <ArrowRight className="h-3.5 w-3.5 shrink-0 transition-transform group-hover:translate-x-0.5" />
                    </p>
                  </div>
                  <div className={'shrink-0 rounded-xl p-2.5 ' + c.chip}><Icon className="h-5 w-5" /></div>
                </CardContent>
              </Card>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
