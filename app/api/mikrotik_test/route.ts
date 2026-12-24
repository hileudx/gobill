import { NextRequest } from 'next/server';
import { queryExec, queryOne } from '@/lib/server/db';
import { json, fail, requireCap } from '@/lib/server/auth';
import { routerOS } from '@/lib/server/routeros';
import { nowJakarta } from '@/lib/server/time';

export async function POST(req: NextRequest) {
  const u = await requireCap(req, 'mikrotik.test');
  if (u instanceof Response) return u;
  const body = await req.json().catch(() => ({} as any));
  const id = Number(body.router_id || 0);
  const row = await queryOne('SELECT * FROM routers WHERE id=?', [id]);
  if (!row) return fail('Router tidak ditemukan.', 404);
  const client = routerOS(row, 5000);
  const connected = await client.connect();
  if (connected) {
    try { await client.comm('/system/identity/print'); } catch {}
  }
  client.disconnect();
  const status = connected ? 'online' : 'offline';
  await queryExec("UPDATE routers SET status=?,last_check=? WHERE id=?", [status, nowJakarta(), id]);
  return json({ success: connected, message: connected ? `Konek ke ${row.ip_address} OK` : `Gagal konek ke ${row.ip_address}` });
}
