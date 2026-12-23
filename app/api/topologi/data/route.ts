import { NextRequest } from 'next/server';
import { queryAll } from '@/lib/server/db';
import { json, requireCap } from '@/lib/server/auth';

export async function GET(req: NextRequest) {
  const u = await requireCap(req, 'topologi.view');
  if (u instanceof Response) return u;
  const rows = await queryAll('SELECT id, nama_odp, koordinat, latitude, longitude FROM odp ORDER BY nama_odp ASC, id DESC');
  return json({ success: true, rows });
}
