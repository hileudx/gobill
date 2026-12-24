import { NextRequest } from 'next/server';
import { queryOne } from '@/lib/server/db';
import { hasCapability, json, requireCap } from '@/lib/server/auth';

// Dashboard hanya menampilkan ringkasan pelanggan (arahan pengguna
// 2026-12-24). Endpoint ini sengaja hanya menghitung & mengirim data itu,
// dan hanya bila pengguna punya capability customers.view.

async function pelangganSection() {
  // Definisi "online": pelanggan berstatus aktif yang pada sinkronisasi
  // terakhir (cron sync_koneksi, membaca /ppp/active di MikroTik) tercatat
  // punya sesi PPPoE aktif (status_koneksi='online'). Ini BUKAN cek live:
  // bila cron/router mati, angkanya bisa basi — karena itu waktu sinkron
  // terakhir (MAX last_seen sesi online) ikut dikirim untuk ditampilkan.
  const row = await queryOne(
    `SELECT
       COUNT(*) AS total,
       SUM(CASE WHEN status='aktif' THEN 1 ELSE 0 END) AS aktif,
       SUM(CASE WHEN status='isolir' THEN 1 ELSE 0 END) AS isolir,
       SUM(CASE WHEN status='aktif' AND status_koneksi='online' THEN 1 ELSE 0 END) AS online,
       SUM(CASE WHEN status='isolir' AND status_koneksi='online' THEN 1 ELSE 0 END) AS online_isolir,
       MAX(CASE WHEN status_koneksi='online' THEN last_seen END) AS sinkron_terakhir
     FROM customers`
  );
  return {
    total: Number(row?.total || 0),
    aktif: Number(row?.aktif || 0),
    isolir: Number(row?.isolir || 0),
    online: Number(row?.online || 0),
    onlineIsolir: Number(row?.online_isolir || 0),
    sinkronTerakhir: row?.sinkron_terakhir ? String(row.sinkron_terakhir) : null,
  };
}

export async function GET(req: NextRequest) {
  const u = await requireCap(req, 'dashboard');
  if (u instanceof Response) return u;
  const pelanggan = hasCapability(u, 'customers.view') ? await pelangganSection() : null;
  return json({ success: true, pelanggan });
}
