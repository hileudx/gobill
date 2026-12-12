// @ts-nocheck
import Link from 'next/link';
import { initDb, q1 } from '@/lib/server/db';
import { UserCheck, UserX, Wifi, WifiOff, ArrowRight } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';

export const metadata = { title: 'Dashboard' };
export const dynamic = 'force-dynamic';

export default async function DashboardPage() {
  await initDb();
  const pelangganAktif = Number((await q1("SELECT COUNT(*) as c FROM customers WHERE status='aktif'"))?.c ?? 0);
  const pelangganIsolir = Number((await q1("SELECT COUNT(*) as c FROM customers WHERE status='isolir'"))?.c ?? 0);
  const pelangganOnline = Number((await q1("SELECT COUNT(*) as c FROM customers WHERE status_koneksi='online'"))?.c ?? 0);
  const pelangganOffline = Number((await q1("SELECT COUNT(*) as c FROM customers WHERE status_koneksi='offline' AND status='aktif'"))?.c ?? 0);
  const cards = [
    { label: 'Pelanggan Aktif', value: pelangganAktif, hint: 'Berstatus aktif', icon: UserCheck, href: '/customers?status=aktif', bar: 'bg-emerald-500', chip: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400' },
    { label: 'Pelanggan Isolir', value: pelangganIsolir, hint: 'Sedang terisolir', icon: UserX, href: '/customers?status=isolir', bar: 'bg-rose-500', chip: 'bg-rose-500/10 text-rose-600 dark:text-rose-400' },
    { label: 'Online Sekarang', value: pelangganOnline, hint: 'Terhubung ke MikroTik', icon: Wifi, href: '/customers?status=aktif&koneksi=online', bar: 'bg-sky-500', chip: 'bg-sky-500/10 text-sky-600 dark:text-sky-400' },
    { label: 'Offline (Aktif)', value: pelangganOffline, hint: 'Belum terhubung', icon: WifiOff, href: '/customers?status=aktif&koneksi=offline', bar: 'bg-amber-500', chip: 'bg-amber-500/10 text-amber-600 dark:text-amber-400' },
  ];
  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Overview</p>
        <h1 className="text-xl font-semibold sm:text-2xl">Dashboard</h1>
        <p className="text-sm text-muted-foreground">Ringkasan pelanggan dan koneksi.</p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {cards.map((c) => {
          const Icon = c.icon;
          return (
            <Link key={c.label} href={c.href} className="group block">
              <Card className="relative overflow-hidden transition duration-200 hover:-translate-y-0.5 hover:shadow-lg">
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
