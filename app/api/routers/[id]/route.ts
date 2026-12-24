import { NextRequest } from 'next/server';
import { queryExec, queryOne } from '@/lib/server/db';
import { fail, ok, requireCap } from '@/lib/server/auth';

export async function DELETE(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const u = await requireCap(req, 'routers.manage');
  if (u instanceof Response) return u;
  const { id } = await ctx.params;
  const n = Number(id);
  if (!Number.isInteger(n) || n <= 0) return fail('ID tidak valid.', 400);
  try {
    const router = await queryOne('SELECT id FROM routers WHERE id=?', [n]);
    if (!router) return fail('Router tidak ditemukan.', 404);
    // Guard referensi: router yang masih dipakai pelanggan/voucher (atau
    // punya job sinkronisasi pending) tidak boleh dihapus diam-diam —
    // secret PPPoE/voucher di MikroTiknya jadi yatim tanpa jalur kelola.
    const cust = await queryOne('SELECT COUNT(*) as c FROM customers WHERE router_id=?', [n]);
    const vouch = await queryOne('SELECT COUNT(*) as c FROM hotspot_vouchers WHERE router_id=?', [n])
      .catch(() => ({ c: 0 }));
    const jobs = await queryOne(
      "SELECT COUNT(*) as c FROM sync_jobs WHERE router_id=? AND status IN ('pending','failed')", [n],
    ).catch(() => ({ c: 0 }));
    const custCount = Number(cust?.c || 0);
    const vouchCount = Number((vouch as any)?.c || 0);
    const jobCount = Number((jobs as any)?.c || 0);
    if (custCount > 0 || vouchCount > 0 || jobCount > 0) {
      const parts = [
        custCount > 0 ? `${custCount} pelanggan` : '',
        vouchCount > 0 ? `${vouchCount} voucher hotspot` : '',
        jobCount > 0 ? `${jobCount} job sinkronisasi pending/gagal` : '',
      ].filter(Boolean).join(', ');
      return fail(`Router masih dipakai ${parts}. Pindahkan/selesaikan dulu sebelum menghapus.`, 409);
    }
    const res = await queryExec('DELETE FROM routers WHERE id=?', [n]);
    if (!res.changes) return fail('Router tidak ditemukan.', 404);
    return ok('Router dihapus.');
  } catch (e) {
    console.error('delete router', e);
    return fail('Gagal menghapus router.', 500);
  }
}
