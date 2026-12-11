// @ts-nocheck
import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/server/session';
import { initDb, getSetting, q1 } from '@/lib/server/db';
import AppShell from '@/components/layout/AppShell';

export default async function MainLayout({ children }: { children: React.ReactNode }) {
  await initDb();
  const user = await getCurrentUser();
  if (!user) redirect('/login');
  let pendingQ = 0;
  try { pendingQ = Number((await q1("SELECT COUNT(*) as c FROM wa_queue WHERE status='pending'"))?.c ?? 0); } catch {}
  const appName = await getSetting('app_name', 'GoBill') || 'GoBill';
  const appLogo = await getSetting('app_logo', '') || '';
  return <AppShell user={user} appName={appName} appLogo={appLogo} pendingQ={pendingQ}>{children}</AppShell>;
}
