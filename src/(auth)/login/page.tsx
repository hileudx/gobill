"use client";
// @ts-nocheck
import * as React from 'react';
import LoginForm from './LoginForm';
import { probeSession } from '@/lib/client/api';

export default function LoginPage() {
  const [appName, setAppName] = React.useState('Gobill');
  const [appLogo, setAppLogo] = React.useState('/assets/img/app-logo.webp?v=2');
  const [state, setState] = React.useState<'checking' | 'login' | 'unavailable'>('checking');
  const [err, setErr] = React.useState('');
  const [retryKey, setRetryKey] = React.useState(0);

  React.useEffect(() => {
    let active = true;
    setState('checking');
    setErr('');
    (async () => {
      const probe = await probeSession();
      if (!active) return;
      if (probe.status === 'authenticated') {
        window.location.replace('/dashboard');
        return;
      }
      if (probe.status === 'unavailable') {
        setErr(probe.message || 'Server sibuk, silakan coba lagi.');
        setState('unavailable');
        return;
      }
      setState('login');
      try {
        const r2 = await fetch('/api/public-settings', { credentials: 'same-origin' });
        const p = await r2.json().catch(() => ({}));
        if (active && p && p.success) {
          if (p.app_name) setAppName(p.app_name);
          if (p.app_logo) setAppLogo(p.app_logo);
        }
      } catch {}
    })();
    return () => { active = false; };
  }, [retryKey]);

  if (state === 'checking') {
    return <p className="text-sm text-muted-foreground">Memuat…</p>;
  }
  if (state === 'unavailable') {
    return (
      <div className="flex flex-col items-center justify-center gap-3 px-4 text-center text-sm text-muted-foreground">
        <p>{err}</p>
        <button className="rounded-md border px-3 py-1.5 text-foreground hover:bg-muted" onClick={() => setRetryKey((k) => k + 1)}>Coba lagi</button>
      </div>
    );
  }
  return <LoginForm appName={appName} appLogo={appLogo} />;
}
