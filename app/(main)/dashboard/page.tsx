// @ts-nocheck
import Link from 'next/link';
import { initDb, q1 } from '@/lib/server/db';
import { syncConnectionsBestEffort } from '@/lib/server/services';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

export const metadata = { title: 'Dashboard' };
export const dynamic = 'force-dynamic';

export default async function DashboardPage() {
  await initDb();
  await syncConnectionsBestEffort(); // GET langsung ke MikroTik (tanpa cron)
  const pelangganAktif = Number((await q1("SELECT COUNT(*) as c FROM customers WHERE status='aktif'"))?.c ?? 0);
  const pelangganIsolir = Number((await q1("SELECT COUNT(*) as c FROM customers WHERE status='isolir'"))?.c ?? 0);
  const pelangganOnline = Number((await q1("SELECT COUNT(*) as c FROM customers WHERE status_koneksi='online'"))?.c ?? 0);
  const pelangganOffline = Number((await q1("SELECT COUNT(*) as c FROM customers WHERE status_koneksi='offline' AND status='aktif'"))?.c ?? 0);
  const cards = [
    { label: 'Pelanggan Aktif', value: pelangganAktif, icon: 'fas fa-user-check', href: '/customers?status=aktif' },
    { label: 'Pelanggan Isolir', value: pelangganIsolir, icon: 'fas fa-user-slash', href: '/customers?status=isolir' },
    { label: 'Online Sekarang', value: pelangganOnline, icon: 'fas fa-signal', href: '/customers?status=aktif&koneksi=online' },
    { label: 'Offline (Aktif)', value: pelangganOffline, icon: 'fas fa-signal-slash', href: '/customers?status=aktif&koneksi=offline' },
  ];
  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Overview</p>
        <h1 className="text-2xl font-semibold">Dashboard</h1>
        <p className="text-sm text-muted-foreground">Ringkasan pelanggan dan koneksi.</p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {cards.map((c) => (
          <Link key={c.label} href={c.href} className="block">
            <Card className="transition hover:shadow-md">
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-sm font-medium">{c.label}</CardTitle>
                <i className={c.icon + ' text-muted-foreground'} />
              </CardHeader>
              <CardContent><div className="text-3xl font-bold">{c.value}</div></CardContent>
            </Card>
          </Link>
        ))}
      </div>
    </div>
  );
}
