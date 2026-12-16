// @ts-nocheck
import * as React from 'react';
import AppShell from '@/components/layout/AppShell';

import { Outlet } from 'react-router-dom';
import { REFRESH_EVENT } from '@/lib/refresh';

export default function MainLayout() {
  const [user, setUser] = React.useState<any>(null);
  const [ready, setReady] = React.useState(false);
  const [appName, setAppName] = React.useState('Gobill');
  const [appLogo, setAppLogo] = React.useState('/assets/img/app-logo.webp?v=2');
  const [refreshKey, setRefreshKey] = React.useState(0);
  // ponytail: refresh = remount AppShell+Outlet (data halaman fetch ulang dari API);
  // <Toaster/> ada di luar MainLayout sehingga toast tidak ikut hilang. Upgrade ke
  // query invalidation bila suatu halaman butuh update parsial tanpa remount penuh.
  React.useEffect(() => {
    const onRefresh = () => setRefreshKey(k => k + 1);
    window.addEventListener(REFRESH_EVENT, onRefresh);
    return () => window.removeEventListener(REFRESH_EVENT, onRefresh);
  }, []);
  React.useEffect(() => {
    (async () => {
      try {
        const r = await fetch('/api/me', { credentials: 'same-origin' });
        const d = await r.json().catch(() => ({}));
        if (!r.ok || !d.success || !d.user) { window.location.replace('/login'); return; }
        setUser({ ...d.user, invoiceCounts: d.invoiceCounts || null, permissions: d.permissions || [], permissionDefs: d.permissionDefs || [] });
        const r2 = await fetch('/api/public-settings', { credentials: 'same-origin' });
        const p = await r2.json().catch(() => ({}));
        if (p && p.success) { if (p.app_name) setAppName(p.app_name); if (p.app_logo) setAppLogo(p.app_logo); }
      } catch { window.location.replace('/login'); return; }
      setReady(true);
    })();
  }, []);
  if (!ready || !user) return <div className="flex min-h-screen items-center justify-center text-sm text-muted-foreground">Memuat…</div>;
  return <AppShell key={refreshKey} user={user} appName={appName} appLogo={appLogo}><Outlet key={refreshKey} /></AppShell>;
}
