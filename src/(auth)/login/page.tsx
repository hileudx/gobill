// @ts-nocheck
import * as React from 'react';
import LoginForm from './LoginForm';

export default function LoginPage() {
  const [appName, setAppName] = React.useState('Gobill');
  const [appLogo, setAppLogo] = React.useState('/assets/img/app-logo.webp?v=2');
  React.useEffect(() => {
    (async () => {
      try {
        const r = await fetch('/api/me', { credentials: 'same-origin' });
        const d = await r.json().catch(() => ({}));
        if (r.ok && d.success && d.user) { window.location.replace('/dashboard'); return; }
        const r2 = await fetch('/api/public-settings', { credentials: 'same-origin' });
        const p = await r2.json().catch(() => ({}));
        if (p && p.success) { if (p.app_name) setAppName(p.app_name); if (p.app_logo) setAppLogo(p.app_logo); }
      } catch {}
    })();
  }, []);
  return <LoginForm appName={appName} appLogo={appLogo} />;
}
