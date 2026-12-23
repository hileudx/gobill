import { NextRequest } from 'next/server';
import { queryAll } from '@/lib/server/db';
import { json, requireCap } from '@/lib/server/auth';

export async function GET(req: NextRequest) {
  const u = await requireCap(req, 'routers.view');
  if (u instanceof Response) return u;
  // api_password sengaja tidak dipilih: tidak pernah dikirim ke browser.
  const rows = await queryAll(
    'SELECT id, lokasi_site, ip_address, api_username, api_port, status, last_check, remote_port FROM routers ORDER BY lokasi_site ASC, id DESC'
  );
  return json({ success: true, rows });
}
