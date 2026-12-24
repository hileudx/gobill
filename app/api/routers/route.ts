import { NextRequest } from 'next/server';
import { isIP } from 'node:net';
import { queryExec, queryOne } from '@/lib/server/db';
import { encryptPassword, fail, ok, requireCap } from '@/lib/server/auth';
import { DEFAULT_REMOTE_PORT, remotePortError } from '@/lib/server/remote';

export async function POST(req: NextRequest) {
  const u = await requireCap(req, 'routers.manage');
  if (u instanceof Response) return u;
  const b = await req.json().catch(() => ({} as any));
  const id = Number(b.id || 0);
  const lokasi = String(b.lokasi_site || b.name || '').trim();
  const ip = String(b.ip_address || b.ip || '').trim();
  const user = String(b.api_username || b.username || '').trim();
  const pass = String(b.api_password || b.password || '');
  if (!lokasi || !ip || !user) return fail('Lokasi, IP, dan username wajib diisi.', 400);
  // Host router: IP (v4/v6) atau hostname valid saja — tanpa skema,
  // port, path, atau userinfo yang bisa mengacaukan koneksi API.
  const hostnameOk = ip.length <= 253 && ip.split('.').every(label =>
    /^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?$/.test(label));
  // Bentuk numerik murni (mis. 999.1.1.1) yang bukan IP valid ditolak,
  // tidak lolos sebagai "hostname".
  if (!isIP(ip) && (!hostnameOk || /^[0-9.]+$/.test(ip))) return fail('IP/hostname router tidak valid.', 400);
  const rawApiPort = b.api_port ?? b.port;
  const apiPort = (rawApiPort === undefined || rawApiPort === null || rawApiPort === '') ? 8728 : Number(rawApiPort);
  if (!Number.isInteger(apiPort) || apiPort < 1 || apiPort > 65535)
    return fail('Port API harus angka 1-65535.', 400);
  // Port remote: default 18080 untuk router baru. Router lama yang
  // portnya tidak diubah tidak divalidasi ulang (edit field lain
  // tidak terkunci), tetapi begitu port diubah nilainya harus aman;
  // startRemote menolak memakai port lama yang berbahaya (mis. 22).
  let remotePort = b.remote_port === undefined || b.remote_port === null || b.remote_port === ''
    ? DEFAULT_REMOTE_PORT : Number(b.remote_port);
  try {
    if (id) {
      const existing = await queryOne('SELECT remote_port FROM routers WHERE id=?', [id]);
      if (!existing) return fail('Router tidak ditemukan.', 404);
      if (b.remote_port === undefined || b.remote_port === null || b.remote_port === '')
        remotePort = Number(existing.remote_port || DEFAULT_REMOTE_PORT);
      if (remotePort !== Number(existing.remote_port)) {
        const portError = remotePortError(remotePort);
        if (portError) return fail(portError, 400);
        if (remotePort === apiPort) return fail('Port remote tidak boleh sama dengan port API MikroTik.', 400);
      }
    } else {
      const portError = remotePortError(remotePort);
      if (portError) return fail(portError, 400);
      if (remotePort === apiPort) return fail('Port remote tidak boleh sama dengan port API MikroTik.', 400);
    }
  } catch (e) {
    console.error('routers POST validasi', e);
    return fail('Gagal menyimpan router.', 500);
  }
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
