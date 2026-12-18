// @ts-nocheck
import * as React from 'react';
import { Link } from 'react-router-dom';
import { UserCheck, UserX, Wifi, WifiOff, ArrowRight, Building2, Server, Database, Cloud, CheckCircle2 } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';

function IspsDashboard() {
  const [d, setD] = React.useState<any>(null);
  const [err, setErr] = React.useState('');
  React.useEffect(() => {
    fetch('/api/dashboard', { credentials: 'same-origin' }).then(async (r) => {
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

function SaasDashboard() {
  const [d, setD] = React.useState<any>(null);
  const [err, setErr] = React.useState('');

  React.useEffect(() => {
    fetch('/api/saas/overview', { credentials: 'same-origin' }).then(async (r) => {
      const j = await r.json().catch(() => ({}));
      if (r.status === 401) { window.location.replace('/login'); return; }
      if (!j.success) { setErr(j.message || 'Gagal memuat overview SaaS.'); return; }
      setD(j);
    }).catch(() => setErr('Tidak dapat menghubungi server.'));
  }, []);

  const cards = d ? [
    { label: 'Total Tenant', value: d.total ?? 0, hint: `${d.aktif} aktif, ${d.nonaktif} nonaktif`, icon: Building2, href: '/tenants', bar: 'bg-chart-1', chip: 'bg-chart-1/10 text-chart-1' },
    { label: 'Turso Cloud DB', value: d.turso ?? 0, hint: 'Database terdistribusi', icon: Cloud, href: '/tenants', bar: 'bg-chart-3', chip: 'bg-chart-3/10 text-chart-3' },
    { label: 'SQLite Lokal', value: d.sqlite ?? 0, hint: 'Direktori file terisolasi', icon: Database, href: '/tenants', bar: 'bg-chart-2', chip: 'bg-chart-2/10 text-chart-2' },
    { label: 'R2 & GOWA', value: d.r2 ? 'Aktif' : 'Standby', hint: d.gowa_url ? 'GOWA terhubung' : 'Backend siap', icon: Server, href: '/tenants', bar: 'bg-emerald-500', chip: 'bg-emerald-500/10 text-emerald-600' },
  ] : [];

  return (
    <div className="stagger space-y-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">SaaS Infrastructure Overview</p>
        <h1 className="text-xl font-heading font-semibold sm:text-2xl">Dashboard SaaS</h1>
        <p className="text-sm text-muted-foreground">Ringkasan infrastruktur multi-tenant, database, dan backend terpusat.</p>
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

      <Card>
        <CardHeader>
          <CardTitle>Status Sistem SaaS</CardTitle>
          <CardDescription>Infrastruktur inti GoBill berjalan dalam mode Schema-Level Multi-Tenant.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center justify-between border-b pb-3">
            <div className="flex items-center gap-3">
              <div className="rounded-full bg-emerald-500/10 p-2 text-emerald-600"><CheckCircle2 className="h-5 w-5" /></div>
              <div>
                <p className="text-sm font-medium">Control Database (Turso)</p>
                <p className="text-xs text-muted-foreground">Registry tenant aktif dan tersinkronisasi.</p>
              </div>
            </div>
            <Badge variant="outline" className="bg-emerald-500/10 text-emerald-600 border-emerald-500/20">Operational</Badge>
          </div>

          <div className="flex items-center justify-between border-b pb-3">
            <div className="flex items-center gap-3">
              <div className="rounded-full bg-emerald-500/10 p-2 text-emerald-600"><CheckCircle2 className="h-5 w-5" /></div>
              <div>
                <p className="text-sm font-medium">Middleware Tenant Resolver</p>
                <p className="text-xs text-muted-foreground">Header <code className="text-xs font-mono">X-Tenant-ID</code> dan isolasi context DB aktif.</p>
              </div>
            </div>
            <Badge variant="outline" className="bg-emerald-500/10 text-emerald-600 border-emerald-500/20">Active</Badge>
          </div>

          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="rounded-full bg-emerald-500/10 p-2 text-emerald-600"><CheckCircle2 className="h-5 w-5" /></div>
              <div>
                <p className="text-sm font-medium">Cloudflare Tunnel & R2 Storage</p>
                <p className="text-xs text-muted-foreground">Koneksi jaringan dan penyimpanan file aman.</p>
              </div>
            </div>
            <Badge variant="outline" className="bg-emerald-500/10 text-emerald-600 border-emerald-500/20">Connected</Badge>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

export default function DashboardPage() {
  const [mode, setMode] = React.useState<'loading' | 'saas' | 'isps'>('loading');
  React.useEffect(() => {
    fetch('/api/me', { credentials: 'same-origin' }).then(async (r) => {
      const j = await r.json().catch(() => ({}));
      if (r.status === 401 || !j.success) { window.location.replace('/login'); return; }
      const u = j.user || {};
      setMode(u.role === 'super_admin' && u.tenantSlug === 'default' ? 'saas' : 'isps');
    }).catch(() => setMode('isps'));
  }, []);
  if (mode === 'loading') return <p className="text-sm text-muted-foreground">Memuat…</p>;
  return mode === 'saas' ? <SaasDashboard /> : <IspsDashboard />;
}
