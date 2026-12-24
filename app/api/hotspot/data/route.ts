import { NextRequest } from 'next/server';
import { queryAll, queryOne } from '@/lib/server/db';
import { hasCapability, json, requireCap } from '@/lib/server/auth';
import { escapeLike } from '@/lib/server/helpers';

export async function GET(req: NextRequest) {
  const me = await requireCap(req, 'hotspot.view');
  if (me instanceof Response) return me;
  const sp = new URL(req.url).searchParams;
  const q = (sp.get('q') || '').trim();
  const status = sp.get('status') || '';
  const routerId = Number(sp.get('router_id') || 0);

  const where: string[] = [];
  const params: any[] = [];
  if (q) {
    const like = '%' + escapeLike(q) + '%';
    where.push("(v.username ILIKE ? ESCAPE '\\' OR v.nama_paket ILIKE ? ESCAPE '\\')");
    params.push(like, like);
  }
  if (status === 'aktif' || status === 'nonaktif') { where.push('v.status = ?'); params.push(status); }
  if (routerId) { where.push('v.router_id = ?'); params.push(routerId); }
  const whereSql = where.length ? ' WHERE ' + where.join(' AND ') : '';

  const counts = await queryOne(
    "SELECT COUNT(*) as total, SUM(CASE WHEN v.status='aktif' THEN 1 ELSE 0 END) as aktif FROM hotspot_vouchers v" + whereSql,
    params
  );
  // Pagination nyata (25/halaman) menggantikan batas diam-diam 500 baris.
  const perPage = 25;
  const total = Number(counts?.total || 0);
  let page = Math.max(1, Math.trunc(Number(sp.get('page') || 1)) || 1);
  page = Math.min(page, Math.max(1, Math.ceil(total / perPage)));
  const rows = await queryAll(
    'SELECT v.id, v.router_id, v.package_id, v.batch_id, v.username, v.password, v.mode, v.profile, v.nama_paket, v.harga, v.durasi, v.status, v.sync_status, v.created_at, r.lokasi_site AS router_name, r.ip_address AS router_ip FROM hotspot_vouchers v LEFT JOIN routers r ON r.id=v.router_id' +
      whereSql + ' ORDER BY v.id DESC LIMIT ? OFFSET ?',
    [...params, perPage, (page - 1) * perPage]
  );
  const routers = await queryAll('SELECT id, lokasi_site, ip_address, status FROM routers ORDER BY lokasi_site ASC, id DESC');
  const packages = await queryAll(
    "SELECT id, nama_paket, harga, profile_mikrotik, tipe, durasi FROM packages WHERE tipe='hotspot' ORDER BY nama_paket ASC, id DESC"
  );
  return json({
    success: true,
    rows,
    routers,
    packages,
    counts: { total, aktif: Number(counts?.aktif || 0) },
    total,
    page,
    perPage,
    canGenerate: hasCapability(me, 'hotspot.generate'),
  });
}
