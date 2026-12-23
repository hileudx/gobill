import { NextRequest } from 'next/server';
import { queryAll } from '@/lib/server/db';
import { json, requireCap } from '@/lib/server/auth';

export async function GET(req: NextRequest) {
  const u = await requireCap(req, 'olt.view');
  if (u instanceof Response) return u;
  const rows = await queryAll('SELECT id, nama_olt, lokasi, url_remote FROM olts ORDER BY nama_olt ASC, id DESC');
  return json({ success: true, rows });
}
