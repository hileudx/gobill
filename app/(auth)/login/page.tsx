// @ts-nocheck
import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/server/session';
import { initDb, getSetting } from '@/lib/server/db';
import LoginForm from './LoginForm';

export const metadata = { title: 'Login' };
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic'; // baca settings dari DB: jangan prerender saat build
export default async function LoginPage() {
  await initDb();
  const user = await getCurrentUser();
  if (user) redirect('/dashboard');
  const appName = await getSetting('app_name', 'GoBill') || 'GoBill';
  const appLogo = await getSetting('app_logo', '') || '';
  return <LoginForm appName={appName} appLogo={appLogo} />;
}
