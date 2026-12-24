import { NextRequest } from 'next/server';
import { queryExec, queryOne } from '@/lib/server/db';
import { fail, ok, requireCap } from '@/lib/server/auth';

export async function DELETE(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const u = await requireCap(req, 'packages.manage');
  if (u instanceof Response) return u;
  const { id } = await ctx.params;
  const n = Number(id);
  if (!Number.isInteger(n) || n <= 0) return fail('ID tidak valid.', 400);
  try {
    const pkg = await queryOne('SELECT id FROM packages WHERE id=?', [n]);
    if (!pkg) return fail('Paket tidak ditemukan.', 404);
    // Guard referensi: paket yang masih dipakai pelanggan/voucher tidak
    // boleh dihapus diam-diam (pelanggan jadi tanpa paket dan hilang dari
    // generate tagihan). Pindahkan dulu pemakainya ke paket lain.
    const cust = await queryOne('SELECT COUNT(*) as c FROM customers WHERE package_id=?', [n]);
    const vouch = await queryOne('SELECT COUNT(*) as c FROM hotspot_vouchers WHERE package_id=?', [n])
      .catch(() => ({ c: 0 }));
    const custCount = Number(cust?.c || 0);
    const vouchCount = Number((vouch as any)?.c || 0);
    if (custCount > 0 || vouchCount > 0) {
      const parts = [
        custCount > 0 ? `${custCount} pelanggan` : '',
        vouchCount > 0 ? `${vouchCount} voucher hotspot` : '',
      ].filter(Boolean).join(' dan ');
      return fail(`Paket masih dipakai ${parts}. Pindahkan dulu ke paket lain sebelum menghapus.`, 409);
    }
    const res = await queryExec('DELETE FROM packages WHERE id=?', [n]);
    if (!res.changes) return fail('Paket tidak ditemukan.', 404);
    return ok('Paket dihapus.');
  } catch (e) {
    console.error('delete package', e);
    return fail('Gagal menghapus paket.', 500);
  }
}
