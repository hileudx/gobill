import { json } from '@/lib/server/auth';

const staticAppName = 'Gobill';
const staticAppLogo = '/assets/img/app-logo.webp?v=2';

export async function GET() {
  return json({ success: true, app_name: staticAppName, app_logo: staticAppLogo });
}
