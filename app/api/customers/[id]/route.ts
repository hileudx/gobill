import { NextRequest } from 'next/server';
import fs from 'node:fs/promises';
import path from 'node:path';
import { queryExec, queryOne } from '@/lib/server/db';
import { fail, ok, requireCap } from '@/lib/server/auth';
import { applyPppoeRemove, enqueueSyncJob } from '@/lib/server/sync';

export async function DELETE(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const me = await requireCap(req, 'customers.delete');
  if (me instanceof Response) return me;
  const { id } = await ctx.params;
  const n = Number(id);
  if (!n) return fail('ID tidak valid.', 400);
  try {
    const customer = await queryOne('SELECT foto_rumah, router_id, pppoe_username FROM customers WHERE id=?',[n]);
    if (!customer) return fail('Pelanggan tidak ditemukan.', 404);
    // Snapshot secret tercatat sebelum baris dihapus (T5): penghapusan
    // pelanggan harus menghapus/menonaktifkan secret-nya di MikroTik,
    // bukan meninggalkan kredensial aktif.
    const routerId = Number(customer.router_id || 0);
    const username = String(customer.pppoe_username || '').trim();
    await queryExec('DELETE FROM customers WHERE id=?', [n]);
    // Antrean WA pending pelanggan ini tidak boleh terkirim setelah dihapus.
    await queryExec(
      "UPDATE wa_queue SET status='cancelled', respon='Dibatalkan: pelanggan dihapus.' WHERE status='pending' AND customer_id=?",
      [n],
    ).catch(() => {});
    let microMsg = '';
    if (routerId && username) {
      const removed = await applyPppoeRemove(routerId, username);
      microMsg = ' ' + removed.message;
      if (!removed.ok) {
        await enqueueSyncJob('pppoe_remove', { router_id: routerId, username }, {
          routerId, dedupKey: `pppoe_remove:${routerId}:${username}`,
        }).catch(e => console.error('[customers delete] enqueue sync gagal', e));
        microMsg += ' Penghapusan secret dijadwalkan ulang otomatis; lihat menu Cron.';
      }
    }
    const photo = String(customer?.foto_rumah || '');
    if (photo.startsWith('/assets/img/')) {
      const name = path.basename(photo.split('?')[0]);
      if (name.startsWith('customer-')) {
        const uploads = path.resolve(process.env.GOBILL_DATA_DIR || path.join(process.cwd(),'data'),'uploads');
        await fs.unlink(path.join(uploads,name)).catch(()=>{});
      }
    }
    return ok('Pelanggan berhasil dihapus.' + microMsg);
  } catch (e) {
    console.error('delete customer error', e);
    return fail('Gagal menghapus pelanggan.', 500);
  }
}
