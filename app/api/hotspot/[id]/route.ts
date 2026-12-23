import { NextRequest } from 'next/server';
import { queryExec, queryOne } from '@/lib/server/db';
import { fail, ok, requireCap } from '@/lib/server/auth';
import { removeHotspotUser, setHotspotUserDisabled } from '@/lib/server/hotspot';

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
  const loaded = await loadVoucher(Number(id));
  if (!loaded) return fail('Voucher tidak ditemukan.', 404);
  let note = '';
  if (loaded.router) {
    const res = await removeHotspotUser(loaded.router, String(loaded.voucher.username));
    note = res.ok ? ' ' + res.message : ` Catatan: gagal hapus di MikroTik (${res.message}) — voucher mungkin masih bisa login, hapus manual di MikroTik bila perlu.`;
  }
  await queryExec('DELETE FROM hotspot_vouchers WHERE id=?', [Number(id)]);
  return ok('Voucher dihapus.' + note);
}

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const u = await requireCap(req, 'hotspot.generate');
  if (u instanceof Response) return u;
  const { id } = await ctx.params;
  const b = await req.json().catch(() => ({} as any));
  const disabled = b.disabled === true || b.disabled === 'yes' || b.disabled === 1 || b.disabled === '1';
  const loaded = await loadVoucher(Number(id));
  if (!loaded) return fail('Voucher tidak ditemukan.', 404);
  if (loaded.router) {
    const res = await setHotspotUserDisabled(loaded.router, String(loaded.voucher.username), disabled);
    if (!res.ok) return fail('Gagal mengubah voucher di MikroTik: ' + res.message, 502);
  } else if (!loaded.voucher.router_id) {
    return fail('Router voucher ini sudah tidak ada, status hanya diubah di aplikasi.', 400);
  }
  const status = disabled ? 'nonaktif' : 'aktif';
  await queryExec('UPDATE hotspot_vouchers SET status=? WHERE id=?', [status, Number(id)]);
  return ok(disabled ? 'Voucher dinonaktifkan.' : 'Voucher diaktifkan lagi.');
}
