'use client';

import * as React from 'react';
import { probeSession } from '@/lib/client/api';

export default function RootRedirect() {
  const [err, setErr] = React.useState('');
  const [retryKey, setRetryKey] = React.useState(0);
  React.useEffect(() => {
    let active = true;
    setErr('');
    probeSession().then((probe) => {
      if (!active) return;
      if (probe.status === 'authenticated') { window.location.replace('/dashboard'); return; }
      if (probe.status === 'unauthenticated') { window.location.replace('/login'); return; }
      setErr(probe.message || 'Server sibuk, silakan coba lagi.');
    });
    return () => { active = false; };
  }, [retryKey]);
  if (err) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 px-4 text-center text-sm text-muted-foreground">
        <p>{err}</p>
        <button className="rounded-md border px-3 py-1.5 text-foreground hover:bg-muted" onClick={() => setRetryKey((k) => k + 1)}>Coba lagi</button>
      </div>
    );
  }
  return <div className="flex min-h-screen items-center justify-center text-sm text-muted-foreground">Memuat…</div>;
}
