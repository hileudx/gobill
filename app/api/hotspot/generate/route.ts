import { NextRequest } from 'next/server';
import { queryAll, queryOne, txExec } from '@/lib/server/db';
import { fail, json, requireCap } from '@/lib/server/auth';
import { nowLocalString } from '@/lib/server/helpers';
import { makeBatchId, pushHotspotUsers, randomCode, sanitizePrefix, type VoucherUser } from '@/lib/server/hotspot';

const MAX_JUMLAH = 200;

export async function POST(req: NextRequest) {
  const u = await requireCap(req, 'hotspot.generate');
  if (u instanceof Response) return u;
  const b = await req.json().catch(() => ({} as any));
  const routerId = Number(b.router_id || 0);
  const packageId = Number(b.package_id || 0);
  const jumlah = Math.trunc(Number(b.jumlah || 0));
  const mode = String(b.mode || 'voucher').toLowerCase() === 'random' ? 'random' : 'voucher';
  const panjang = Math.trunc(Number(b.panjang || 6));
  const prefix = sanitizePrefix(b.prefix || '');

  if (!routerId) return fail('Router wajib dipilih.', 400);
  if (!packageId) return fail('Paket hotspot wajib dipilih.', 400);
  if (!Number.isFinite(jumlah) || jumlah < 1 || jumlah > MAX_JUMLAH) return fail(`Jumlah voucher harus 1-${MAX_JUMLAH}.`, 400);
  if (!Number.isFinite(panjang) || panjang < 4 || panjang > 12) return fail('Panjang kode harus 4-12 karakter.', 400);

  const pkg = await queryOne('SELECT * FROM packages WHERE id=?', [packageId]);
  if (!pkg) return fail('Paket tidak ditemukan.', 404);
  if (String(pkg.tipe || 'pppoe') !== 'hotspot') return fail('Paket yang dipilih bukan paket hotspot. Buat paket bertipe Hotspot di menu Paket.', 400);
  const router = await queryOne('SELECT * FROM routers WHERE id=?', [routerId]);
  if (!router) return fail('Router tidak ditemukan.', 404);

  const profile = String(pkg.profile_mikrotik || 'default').trim() || 'default';
  const batchId = makeBatchId();
  const comment = `${pkg.nama_paket} | Rp ${Number(pkg.harga || 0)} | ${batchId}`;

  // Generate kandidat unik (dalam batch), lalu buang yang sudah dipakai di DB router ini.
  const users: VoucherUser[] = [];
  const seen = new Set<string>();
  for (let round = 0; round < 6 && users.length < jumlah; round++) {
    const fresh: VoucherUser[] = [];
    let guard = 0;
    while (fresh.length < jumlah - users.length && guard < jumlah * 30 + 100) {
      guard++;
      const code = randomCode(panjang);
      const username = prefix + code;
      if (seen.has(username)) continue;
      seen.add(username);
      fresh.push({
        username,
        password: mode === 'voucher' ? username : randomCode(panjang),
        profile,
        comment,
        limitUptime: String(pkg.durasi || '').trim().toLowerCase(),
      });
    }
    if (!fresh.length) break;
    const placeholders = fresh.map(() => '?').join(',');
    const taken = await queryAll(
      `SELECT username FROM hotspot_vouchers WHERE router_id=? AND username IN (${placeholders})`,
      [routerId, ...fresh.map(f => f.username)],
    );
    const takenSet = new Set(taken.map(t => String(t.username)));
    for (const f of fresh) if (!takenSet.has(f.username)) users.push(f);
  }
  if (users.length < jumlah) {
    return fail(`Tidak bisa membuat ${jumlah} username unik. Perpanjang kode atau coba lagi.`, 400);
  }

  const pushed = await pushHotspotUsers(router, users);
  if (!pushed.ok.length) {
    const first = pushed.fail[0]?.message || 'Gagal membuat voucher di MikroTik.';
    return json({ success: false, message: `Gagal konek/ membuat voucher di MikroTik ${router.ip_address}: ${first}`, gagal: pushed.fail, batch_id: batchId }, 502);
  }

  const createdAt = nowLocalString();
  const sql = 'INSERT INTO hotspot_vouchers (router_id, package_id, batch_id, username, password, mode, profile, nama_paket, harga, durasi, status, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)';
  await txExec(pushed.ok.map(v => [
    sql, routerId, packageId, batchId, v.username, v.password, mode, v.profile,
    String(pkg.nama_paket || ''), Number(pkg.harga || 0), v.limitUptime, 'aktif', (u as any).id, createdAt,
  ]));

  const vouchers = await queryAll(
    'SELECT v.*, r.lokasi_site AS router_name, r.ip_address AS router_ip FROM hotspot_vouchers v LEFT JOIN routers r ON r.id=v.router_id WHERE v.batch_id=? ORDER BY v.id ASC',
    [batchId],
  );
  const gagalNote = pushed.fail.length ? ` ${pushed.fail.length} voucher gagal dibuat di MikroTik.` : '';
  return json({
    success: true,
    message: `${pushed.ok.length} voucher hotspot dibuat.${gagalNote}`,
    batch_id: batchId,
    vouchers,
    gagal: pushed.fail,
  });
}
