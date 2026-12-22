import { NextRequest } from 'next/server';
import { queryExec, queryOne } from '@/lib/server/db';
import { encryptPassword, fail, ok, requireCap } from '@/lib/server/auth';

export async function POST(req: NextRequest) {
  const u = await requireCap(req, 'routers.manage');
  if (u instanceof Response) return u;
  const b = await req.json().catch(() => ({} as any));
  const id = Number(b.id || 0);
  const lokasi = String(b.lokasi_site || b.name || '').trim();
  const ip = String(b.ip_address || b.ip || '').trim();
  const user = String(b.api_username || b.username || '').trim();
  const pass = String(b.api_password || b.password || '');
  const apiPort = Number(b.api_port || b.port || 8728);
  const remotePort = Number(b.remote_port || 22);
  if (!lokasi || !ip || !user) return fail('Lokasi, IP, dan username wajib diisi.', 400);
  try {
    if (id) {
      if (pass) {
        await queryExec("UPDATE routers SET lokasi_site=?, ip_address=?, api_username=?, api_password=?, api_port=?, remote_port=?, status='unknown' WHERE id=?",
          [lokasi, ip, user, encryptPassword(pass), apiPort, remotePort, id]);
      } else {
        await queryExec("UPDATE routers SET lokasi_site=?, ip_address=?, api_username=?, api_port=?, remote_port=?, status='unknown' WHERE id=?",
          [lokasi, ip, user, apiPort, remotePort, id]);
      }
      return ok('Router diperbarui.');
    } else {
      await queryExec('INSERT INTO routers (lokasi_site, ip_address, api_username, api_password, api_port, remote_port, status) VALUES (?,?,?,?,?,?,?)',
        [lokasi, ip, user, encryptPassword(pass), apiPort, remotePort, 'unknown']);
      return ok('Router ditambahkan.');
    }
  } catch (e) {
    console.error('routers POST', e);
    return fail('Gagal menyimpan router.', 500);
  }
}
