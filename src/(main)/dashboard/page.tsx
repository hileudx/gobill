"use client";
// @ts-nocheck
import { apiFetch } from '@/lib/client/api';
import * as React from 'react';
import { Link } from '@/lib/router';
import { UserCheck, UserX, Wifi, WifiOff, ArrowRight } from 'lucide-react';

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
    { label: 'Pelanggan Aktif', value: d.aktif ?? 0, hint: 'Berstatus aktif', icon: UserCheck, href: '/customers?status=aktif', chip: 'bg-brand-50 text-brand-500 dark:bg-brand-500/15 dark:text-brand-400' },
    { label: 'Pelanggan Isolir', value: d.isolir ?? 0, hint: 'Sedang terisolir', icon: UserX, href: '/customers?status=isolir', chip: 'bg-red-50 text-red-500 dark:bg-red-500/15 dark:text-red-400' },
    { label: 'Online Sekarang', value: d.online ?? 0, hint: 'Terhubung ke MikroTik', icon: Wifi, href: '/customers?status=aktif&koneksi=online', chip: 'bg-green-50 text-green-600 dark:bg-green-500/15 dark:text-green-500' },
    { label: 'Offline (Aktif)', value: d.offlineAktif ?? 0, hint: 'Belum terhubung', icon: WifiOff, href: '/customers?status=aktif&koneksi=offline', chip: 'bg-amber-50 text-amber-600 dark:bg-amber-500/15 dark:text-orange-400' },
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
              <div className="rounded-2xl border border-gray-200 bg-white p-5 transition-shadow duration-200 group-hover:shadow-theme-sm md:p-6 dark:border-gray-800 dark:bg-white/3">
                <div className={'flex h-12 w-12 items-center justify-center rounded-xl [&>svg]:size-6 ' + c.chip}>
                  <Icon />
                </div>
                <div className="mt-5">
                  <span className="text-sm text-gray-500 dark:text-gray-400">{c.label}</span>
                  <h4 className="mt-2 text-title-md leading-8 font-bold break-words text-gray-800 dark:text-white/90">{c.value}</h4>
                  <p className="mt-2 flex items-center gap-1 text-sm font-normal text-gray-500 dark:text-gray-400">
                    <span className="truncate">{c.hint}</span>
                    <ArrowRight className="h-4 w-4 shrink-0 transition-transform group-hover:translate-x-0.5" />
                  </p>
                </div>
              </div>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
