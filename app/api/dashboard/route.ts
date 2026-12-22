import { NextRequest } from 'next/server';
import { queryOne } from '@/lib/server/db';
import { json, requireCap } from '@/lib/server/auth';

async function countWhere(where: string) {
  const row = await queryOne('SELECT COUNT(*) as c FROM customers ' + where);
  return Number(row?.c || 0);
}

export async function GET(req: NextRequest) {
  const u = await requireCap(req, 'dashboard');
  if (u instanceof Response) return u;
  return json({
    success: true,
    aktif: await countWhere("WHERE status='aktif'"),
    isolir: await countWhere("WHERE status='isolir'"),
    online: await countWhere("WHERE status_koneksi='online'"),
    offlineAktif: await countWhere("WHERE status_koneksi='offline' AND status='aktif'"),
  });
}
