// @ts-nocheck
import * as React from 'react';
import AppShell from '@/components/layout/AppShell';

import { Outlet } from 'react-router-dom';
import { REFRESH_EVENT } from '@/lib/refresh';

export default function MainLayout() {
  const [user, setUser] = React.useState<any>(null);
  const [ready, setReady] = React.useState(false);
  const [bootErr, setBootErr] = React.useState('');
  const [appName, setAppName] = React.useState('Gobill');
  const [appLogo, setAppLogo] = React.useState('/assets/img/app-logo.webp?v=2');
  const [refreshKey, setRefreshKey] = React.useState(0);
  const [bootKey, setBootKey] = React.useState(0);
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
      // Retry /api/me beberapa kali: DB (Turso) kadang lambat/timeout sesaat.
      // Hanya redirect ke /login bila server benar-benar bilang 401 (sesi habis).
      let lastErr = '';
      for (let attempt = 0; attempt < 4; attempt++) {
        try {
          const r = await fetch('/api/me', { credentials: 'same-origin' });
          if (r.status === 401) { window.location.replace('/login'); return; }
          const d = await r.json().catch(() => ({}));
          if (r.ok && d.success && d.user) {
            setUser({ ...d.user, invoiceCounts: d.invoiceCounts || null, permissions: d.permissions || [], permissionDefs: d.permissionDefs || [] });
            const r2 = await fetch('/api/public-settings', { credentials: 'same-origin' });
            const p = await r2.json().catch(() => ({}));
            if (p && p.success) { if (p.app_name) setAppName(p.app_name); if (p.app_logo) setAppLogo(p.app_logo); }
            setReady(true);
            return;
          }
          lastErr = d.message || ('Server merespons ' + r.status);
        } catch {
          lastErr = 'Tidak dapat menghubungi server.';
        }
        if (attempt < 3) await new Promise(res => setTimeout(res, 400 * (attempt + 1)));
      }
      setBootErr(lastErr || 'Gagal memuat sesi.');
    })();
  }, [bootKey]);
  if (!ready || !user) {
    if (bootErr) {
      return (
        <div className="flex min-h-screen flex-col items-center justify-center gap-3 text-sm text-muted-foreground">
          <p>{bootErr}</p>
          <button className="rounded-md border px-3 py-1.5 text-foreground hover:bg-muted" onClick={() => { setBootErr(''); setBootKey(k => k + 1); }}>Coba lagi</button>
        </div>
      );
    }
    return <div className="flex min-h-screen items-center justify-center text-sm text-muted-foreground">Memuat…</div>;
  }
  return <AppShell key={refreshKey} user={user} appName={appName} appLogo={appLogo}><Outlet key={refreshKey} /></AppShell>;
}
