"use client";
// @ts-nocheck
import { apiFetch } from '@/lib/client/api';
import * as React from 'react';
import { useSearchParams } from '@/lib/router';
import CategoryTabs from '@/components/shared/CategoryTabs';
import WaSettingsPage from './settings/page';
import WaConnectPage from './connect/page';
import WaTemplatesPage from './templates/page';
import WaLogsPage from './logs/page';
import ReminderPage from '../reminder/page';

// Satu halaman WhatsApp bertab: /wa?tab=pengaturan|sambungkan|template|log|reminder
// Isi tiap tab memakai ulang halaman lama apa adanya (logika tidak ditulis
// ulang); capability per tab sama seperti halaman lama dan tab yang tidak
// berhak disembunyikan. URL lama (/wa/settings, /wa/connect,
// /wa/templates, /wa/logs, /reminder) redirect ke tab yang benar.
const TABS = [
  { key: 'pengaturan', label: 'Pengaturan', cap: 'wa.settings', component: WaSettingsPage },
  { key: 'sambungkan', label: 'Sambungkan', cap: 'wa.connect', component: WaConnectPage },
  { key: 'template', label: 'Template', cap: 'wa.templates', component: WaTemplatesPage },
  { key: 'log', label: 'Log', cap: 'wa.logs', component: WaLogsPage },
  { key: 'reminder', label: 'Reminder', cap: 'wa.send', component: ReminderPage },
];

function Inner() {
  const sp = useSearchParams()[0];
  const requested = sp?.get('tab') || '';
  const [perms, setPerms] = React.useState<any>(null); // null = belum termuat

  React.useEffect(() => {
    apiFetch('/api/me', { credentials: 'same-origin' })
      .then((r) => r.json())
      .then((j: any) => {
        const list = j?.permissions || [];
        setPerms(j?.user?.role === 'super_admin' ? TABS.map((t) => t.cap) : list);
      })
      .catch(() => setPerms([]));
  }, []);

  if (perms === null) {
    return <p className="text-sm text-muted-foreground">Memuat…</p>;
  }
  const visible = TABS.filter((t) => perms.includes(t.cap));
  if (visible.length === 0) {
    return (
      <div className="stagger space-y-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">WhatsApp</p>
          <h1 className="text-xl font-semibold sm:text-2xl">WhatsApp</h1>
        </div>
        <p className="text-sm text-muted-foreground">
          Akun Anda tidak memiliki izin untuk membuka halaman WhatsApp mana pun.{' '}
          <a className="underline" href="/dashboard">Kembali ke Dashboard</a>
        </p>
      </div>
    );
  }
  // Tab yang diminta eksplisit tapi tidak berhak: perilaku sama seperti
  // halaman lama (403 dari API data -> Dashboard), isinya tidak ditampilkan.
  const requestedTab = TABS.find((t) => t.key === requested);
  if (requestedTab && !visible.includes(requestedTab)) {
    if (typeof window !== 'undefined') window.location.replace('/dashboard');
    return <p className="text-sm text-muted-foreground">Memuat…</p>;
  }
  const active = requestedTab || visible[0];
  const ActiveComponent = active.component;
  const items = visible.map((t) => ({
    label: t.label,
    href: '/wa?tab=' + t.key,
    active: t.key === active.key,
  }));
  return (
    <div className="space-y-6">
      <CategoryTabs label="Bagian WhatsApp" items={items} />
      {/* key per tab: ganti tab me-remount isi tab tujuan, state tab lama tidak bocor */}
      <ActiveComponent key={active.key} />
    </div>
  );
}

export default function Page() {
  return (
    <React.Suspense fallback={<p className="text-sm text-muted-foreground">Memuat…</p>}>
      <Inner />
    </React.Suspense>
  );
}
