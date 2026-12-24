import { NextRequest } from 'next/server';
import { queryExec, queryOne } from '@/lib/server/db';
import { fail, ok, requireCap } from '@/lib/server/auth';
import { applyHotspotRemove, applyHotspotSetDisabled, enqueueSyncJob } from '@/lib/server/sync';

async function loadVoucher(id: number) {
  const voucher = await queryOne('SELECT * FROM hotspot_vouchers WHERE id=?', [id]);
  if (!voucher) return null;
  const router = voucher.router_id ? await queryOne('SELECT * FROM routers WHERE id=?', [Number(voucher.router_id)]) : null;
  return { voucher, router };
}

export async function DELETE(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const u = await requireCap(req, 'hotspot.generate');
  if (u instanceof Response) return u;
  const { id } = await ctx.params;
  const voucherId = Number(id);
  const loaded = await loadVoucher(voucherId);
  if (!loaded) return fail('Voucher tidak ditemukan.', 404);
  const { voucher, router } = loaded;
  if (!voucher.router_id) {
    // Router tidak tercatat sama sekali: tidak ada yang bisa dikonfirmasi,
    // baris dihapus dengan catatan jujur (voucher fisik, bila ada, tidak
    // diketahui routernya).
    await queryExec('DELETE FROM hotspot_vouchers WHERE id=?', [voucherId]);
    return ok('Voucher dihapus dari aplikasi. Router voucher tidak tercatat, jadi penghapusan di MikroTik tidak terkonfirmasi.');
  }
  if (!router) {
    return fail('Router voucher ini sudah tidak ada di aplikasi, jadi penghapusan di MikroTik tidak bisa dikonfirmasi. Voucher TIDAK dihapus; periksa router fisiknya manual.', 502);
  }
  // T6: baris DB hanya dihapus setelah penghapusan MikroTik terkonfirmasi.
  // Bila gagal, tandai pending_delete + outbox retry, jangan hapus barisnya.
  const res = await applyHotspotRemove(voucherId, Number(voucher.router_id), String(voucher.username));
  if (res.ok) return ok('Voucher dihapus dari MikroTik dan aplikasi.');
  await queryExec("UPDATE hotspot_vouchers SET sync_status='pending_delete' WHERE id=?", [voucherId]);
  await enqueueSyncJob('hotspot_remove', {
    voucher_id: voucherId, router_id: Number(voucher.router_id), username: String(voucher.username),
  }, { routerId: Number(voucher.router_id), dedupKey: `hotspot_remove:${voucherId}` })
    .catch(e => console.error('[hotspot delete] enqueue sync gagal', e));
  return ok(`Voucher ditandai menunggu hapus: penghapusan di MikroTik belum berhasil (${res.message}) dan dijadwalkan ulang otomatis. Voucher mungkin masih bisa login sampai terhapus; lihat menu Cron.`);
}

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const u = await requireCap(req, 'hotspot.generate');
  if (u instanceof Response) return u;
  const { id } = await ctx.params;
  const voucherId = Number(id);
  const b = await req.json().catch(() => ({} as any));
  const disabled = b.disabled === true || b.disabled === 'yes' || b.disabled === 1 || b.disabled === '1';
  const loaded = await loadVoucher(voucherId);
  if (!loaded) return fail('Voucher tidak ditemukan.', 404);
  const { voucher, router } = loaded;
  if (!voucher.router_id || !router) {
    // Router menggantung: jangan klaim sukses dan jangan ubah status DB saja.
    return fail('Router voucher ini sudah tidak ada/tidak tercatat, jadi status di MikroTik tidak bisa diubah. Status voucher tidak diubah.', 502);
  }
  if (String(voucher.sync_status || '') === 'pending_delete') {
    return fail('Voucher sedang menunggu penghapusan di MikroTik; status tidak bisa diubah.', 409);
  }
  // Keadaan yang diinginkan dicatat di DB dulu; penerapan ke MikroTik
  // (termasuk memutus sesi aktif saat disable) dicoba sekarang dan
  // di-retry outbox bila gagal.
  await queryExec('UPDATE hotspot_vouchers SET status=?, sync_status=? WHERE id=?',
    [disabled ? 'nonaktif' : 'aktif', 'pending', voucherId]);
  const res = await applyHotspotSetDisabled(voucherId, disabled);
  if (res.ok) return ok(res.message);
  await enqueueSyncJob('hotspot_set_disabled', { voucher_id: voucherId, disabled }, {
    routerId: Number(voucher.router_id), dedupKey: `hotspot_set_disabled:${voucherId}`,
  }).catch(e => console.error('[hotspot patch] enqueue sync gagal', e));
  return ok(`${disabled ? 'Voucher dinonaktifkan' : 'Voucher diaktifkan'} di aplikasi, tetapi penerapan ke MikroTik belum berhasil (${res.message}) dan dijadwalkan ulang otomatis; lihat menu Cron.`);
}
