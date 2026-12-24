import { NextRequest } from 'next/server';
import { queryAll, queryExec, queryOne } from '@/lib/server/db';
import { fail, json, requireCap } from '@/lib/server/auth';
import { nowLocalString } from '@/lib/server/helpers';
import { makeBatchId, pushHotspotUsers, randomCode, removeHotspotUser, sanitizePrefix, type VoucherUser } from '@/lib/server/hotspot';
import { enqueueSyncJob } from '@/lib/server/sync';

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

  // Idempotency (T6): klien mengirim UUID per klik generate; pengiriman
  // ulang dengan kunci sama mengembalikan batch yang sama, bukan batch kedua.
  const idempotencyKey = String(b.idempotency_key || '').trim().slice(0, 128);
  if (idempotencyKey) {
    const existingBatch = await queryOne(
      'SELECT batch_id FROM hotspot_batches WHERE idempotency_key=?', [idempotencyKey]);
    if (existingBatch) {
      const vouchers = await queryAll(
        'SELECT v.*, r.lokasi_site AS router_name, r.ip_address AS router_ip FROM hotspot_vouchers v LEFT JOIN routers r ON r.id=v.router_id WHERE v.batch_id=? ORDER BY v.id ASC',
        [existingBatch.batch_id]);
      return json({
        success: true,
        message: 'Batch ini sudah pernah dibuat (idempotency key sama); menampilkan batch yang sama.',
        batch_id: existingBatch.batch_id, vouchers, gagal: [], duplikat: true,
      });
    }
  }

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

  // Catat batch idempotency sebelum membuat voucher: pemenang race yang
  // meng-insert kunci ini yang melanjutkan; yang kalah mengembalikan batch
  // pemenang.
  if (idempotencyKey) {
    const claimed = await queryExec(
      'INSERT INTO hotspot_batches (idempotency_key, batch_id, created_at) VALUES (?,?,?) ON CONFLICT DO NOTHING',
      [idempotencyKey, batchId, nowLocalString()]);
    if (!claimed.changes) {
      const winner = await queryOne(
        'SELECT batch_id FROM hotspot_batches WHERE idempotency_key=?', [idempotencyKey]);
      const vouchers = winner ? await queryAll(
        'SELECT v.*, r.lokasi_site AS router_name, r.ip_address AS router_ip FROM hotspot_vouchers v LEFT JOIN routers r ON r.id=v.router_id WHERE v.batch_id=? ORDER BY v.id ASC',
        [winner.batch_id]) : [];
      return json({
        success: true,
        message: 'Batch ini sedang/sudah dibuat (idempotency key sama); menampilkan batch yang sama.',
        batch_id: winner?.batch_id || batchId, vouchers, gagal: [], duplikat: true,
      });
    }
  }

  // T6: insert baris pending DULU, baru push ke MikroTik, lalu tandai
  // aktif/gagal. Kegagalan di tengah tidak meninggalkan voucher hidup tanpa
  // catatan DB; yang gagal masuk outbox untuk di-retry cron.
  const createdAt = nowLocalString();
  const pending: Array<{ id: number; user: VoucherUser }> = [];
  const gagal: Array<{ username: string; message: string }> = [];
  for (const v of users) {
    const res = await queryExec(
      `INSERT INTO hotspot_vouchers (router_id, package_id, batch_id, username, password, mode, profile, nama_paket, harga, durasi, status, sync_status, created_by, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,'nonaktif','pending',?,?) ON CONFLICT DO NOTHING`,
      [routerId, packageId, batchId, v.username, v.password, mode, v.profile,
        String(pkg.nama_paket || ''), Number(pkg.harga || 0), v.limitUptime, (u as any).id, createdAt]);
    if (res.changes > 0 && res.lastInsertId) pending.push({ id: res.lastInsertId, user: v });
    else gagal.push({ username: v.username, message: 'Username sudah tercatat di aplikasi untuk router ini.' });
  }
  if (!pending.length) {
    return json({ success: false, message: 'Semua username voucher bentrok dengan data yang sudah ada. Coba lagi.', gagal, batch_id: batchId }, 409);
  }

  const pushed = await pushHotspotUsers(router, pending.map(x => x.user));
  const okNames = new Set(pushed.ok.map(v => v.username));
  const failByName = new Map(pushed.fail.map(f => [f.username, f.message]));
  try {
    for (const item of pending) {
      if (okNames.has(item.user.username)) {
        await queryExec("UPDATE hotspot_vouchers SET status='aktif', sync_status='synced' WHERE id=?", [item.id]);
      } else {
        await queryExec("UPDATE hotspot_vouchers SET sync_status='gagal' WHERE id=?", [item.id]);
        gagal.push({ username: item.user.username, message: failByName.get(item.user.username) || 'Gagal dibuat di MikroTik.' });
        await enqueueSyncJob('hotspot_create', { voucher_id: item.id }, {
          routerId, dedupKey: `hotspot_create:${item.id}`,
        }).catch(e => console.error('[hotspot generate] enqueue sync gagal', e));
      }
    }
  } catch (e: any) {
    // Kompensasi: voucher yang sudah terlanjur dibuat di MikroTik tetapi
    // penandaannya di DB gagal dihapus lagi dari MikroTik (best-effort),
    // baris pending tetap tercatat untuk rekonsiliasi/outbox.
    for (const v of pushed.ok) {
      await removeHotspotUser(router, v.username).catch(() => null);
      const item = pending.find(x => x.user.username === v.username);
      if (item) {
        await enqueueSyncJob('hotspot_create', { voucher_id: item.id }, {
          routerId, dedupKey: `hotspot_create:${item.id}`,
        }).catch(() => {});
      }
    }
    console.error('[hotspot generate] gagal menandai hasil push, kompensasi hapus dijalankan', e);
    return json({
      success: false,
      message: 'Voucher tercatat sebagai pending tetapi penandaan hasil gagal; pembuatan dijadwalkan ulang otomatis. Periksa daftar voucher/menu Cron.',
      batch_id: batchId, gagal,
    }, 500);
  }

  const vouchers = await queryAll(
    'SELECT v.*, r.lokasi_site AS router_name, r.ip_address AS router_ip FROM hotspot_vouchers v LEFT JOIN routers r ON r.id=v.router_id WHERE v.batch_id=? ORDER BY v.id ASC',
    [batchId],
  );
  const aktifCount = vouchers.filter((v: any) => v.status === 'aktif' && v.sync_status === 'synced').length;
  if (!aktifCount) {
    const first = gagal[0]?.message || 'Gagal membuat voucher di MikroTik.';
    return json({
      success: false,
      message: `Belum ada voucher yang aktif di MikroTik ${router.ip_address}: ${first} Voucher tercatat pending/gagal dan dijadwalkan sinkronisasi ulang otomatis (menu Cron).`,
      gagal, batch_id: batchId, vouchers,
    }, 502);
  }
  const gagalNote = gagal.length ? ` ${gagal.length} voucher belum aktif di MikroTik dan dijadwalkan sinkronisasi ulang.` : '';
  return json({
    success: true,
    message: `${aktifCount} voucher hotspot dibuat.${gagalNote}`,
    batch_id: batchId,
    vouchers,
    gagal,
  });
}
