import { NextRequest } from 'next/server';
import { queryAll } from '@/lib/server/db';
import { json, requireCap } from '@/lib/server/auth';
import { routerOS, rosTrap } from '@/lib/server/routeros';

export async function GET(req: NextRequest) {
  const u = await requireCap(req, 'unmanaged.view');
  if (u instanceof Response) return u;
  const routers = await queryAll('SELECT * FROM routers ORDER BY lokasi_site ASC, id DESC');
  const registered = new Set(
    (await queryAll("SELECT pppoe_username FROM customers WHERE pppoe_username IS NOT NULL AND pppoe_username <> ''"))
      .map(r => String(r.pppoe_username))
  );

  const down: string[] = [];
  const all: any[] = [];
  await Promise.all(routers.map(async (router) => {
    const label = String(router.lokasi_site || router.ip_address || router.id);
    const client = routerOS(router, 5000);
    if (!await client.connect()) { down.push(label); return; }
    try {
      const sessions = await client.comm('/ppp/active/print');
      if (rosTrap(sessions)) { down.push(label); return; }
      for (const s of sessions) {
        const username = String(s.name || '');
        if (!username || registered.has(username)) continue;
        all.push({
          username,
          router_id: Number(router.id),
          router_name: label,
          ip: String(s.address || ''),
          service: String(s.service || ''),
          uptime: String(s.uptime || ''),
        });
      }
    } catch {
      down.push(label);
    } finally {
      client.disconnect();
    }
  }));
  all.sort((a, b) => a.router_name.localeCompare(b.router_name) || a.username.localeCompare(b.username));
  down.sort();

  const perPage = 25;
  const total = all.length;
  let page = Math.max(1, Math.trunc(Number(new URL(req.url).searchParams.get('page') || 1)) || 1);
  page = Math.min(page, Math.max(1, Math.ceil(total / perPage)));
  return json({
    success: true,
    rows: all.slice((page - 1) * perPage, page * perPage),
    down,
    total,
    page,
    perPage,
    routerCount: routers.length,
  });
}
