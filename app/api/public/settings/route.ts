import { json } from '@/lib/server/auth';
export async function GET() {
  return json({ success: true, app_name: 'Gobill', app_logo: '/assets/img/app-logo.webp?v=2' });
}
