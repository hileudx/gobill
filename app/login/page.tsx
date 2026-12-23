'use client';
// Layout auth ported from TailAdmin free-nextjs-admin-dashboard (MIT):
// panel form di kiri, panel brand di kanan dengan GridShape.
import * as React from 'react';
import LoginPageInner from '@/src/(auth)/login/page';
import GridShape from '@/components/tailadmin/common/grid-shape';
import ThemeToggleButton from '@/components/tailadmin/layout/theme-toggler';

export default function LoginPage() {
  const [appName, setAppName] = React.useState('Gobill');
  const [appLogo, setAppLogo] = React.useState('/assets/img/app-logo.webp?v=2');
  React.useEffect(() => {
    fetch('/api/public-settings', { credentials: 'same-origin' })
      .then((r) => r.json().catch(() => ({})))
      .then((p) => {
        if (p && p.success) {
          if (p.app_name) setAppName(p.app_name);
          if (p.app_logo) setAppLogo(p.app_logo);
        }
      })
      .catch(() => {});
  }, []);

  return (
    <div className="relative z-1 bg-white dark:bg-gray-900">
      <div className="relative flex min-h-screen w-full flex-col justify-center lg:flex-row dark:bg-gray-900">
        <div className="flex w-full flex-1 flex-col lg:w-1/2">
          <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-6 py-10">
            <LoginPageInner />
          </div>
        </div>

        <div className="relative hidden w-full items-center justify-center overflow-hidden bg-brand-950 lg:grid lg:min-h-screen lg:w-1/2 dark:bg-white/5">
          <div className="z-1 flex items-center justify-center">
            <GridShape />
            <div className="flex max-w-xs flex-col items-center">
              {appLogo ? (
                <img src={appLogo} alt={appName} className="mb-4 block h-12 w-auto object-contain" />
              ) : null}
              <p className="text-center font-heading text-xl font-semibold text-white dark:text-white/90">{appName}</p>
              <p className="mt-2 text-center text-gray-400 dark:text-white/60">
                Sistem billing &amp; manajemen pelanggan
              </p>
            </div>
          </div>
        </div>

        <div className="fixed inset-e-6 bottom-6 z-50 hidden sm:block">
          <ThemeToggleButton />
        </div>
      </div>
    </div>
  );
}
