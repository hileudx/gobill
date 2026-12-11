// @ts-nocheck
import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/server/session';
import { initDb, getSetting } from '@/lib/server/db';
import AppShell from '@/components/layout/AppShell';

export default async function MainLayout({ children }: { children: React.ReactNode }) {
  await initDb();
  const user = await getCurrentUser();
  if (!user) redirect('/login');
  const appName = await getSetting('app_name', 'GoBill') || 'GoBill';
  const appLogo = await getSetting('app_logo', '') || '';
  return <AppShell user={user} appName={appName} appLogo={appLogo}>{children}</AppShell>;
}
