import { NextRequest } from 'next/server';
import { queryAll } from '@/lib/server/db';
import { json, requireCap } from '@/lib/server/auth';

export async function GET(req: NextRequest) {
  const u = await requireCap(req, 'wa.logs');
  if (u instanceof Response) return u;
  const rows = await queryAll(
    'SELECT l.id, l.customer_id, l.tipe, l.target, l.pesan, l.status, l.respon, l.created_at, c.nama_pelanggan AS nama_pelanggan FROM wa_logs l LEFT JOIN customers c ON c.id=l.customer_id ORDER BY l.id DESC LIMIT 100'
  );
  return json({ success: true, rows });
}
