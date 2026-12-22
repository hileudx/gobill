import { NextRequest } from 'next/server';
import fs from 'node:fs/promises';
import path from 'node:path';
import { queryExec, queryOne } from '@/lib/server/db';
import { fail, ok, requireCap } from '@/lib/server/auth';

export async function DELETE(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const me = await requireCap(req, 'customers.delete');
  if (me instanceof Response) return me;
  const { id } = await ctx.params;
  const n = Number(id);
  if (!n) return fail('ID tidak valid.', 400);
  try {
    const customer = await queryOne('SELECT foto_rumah FROM customers WHERE id=?',[n]);
    await queryExec('DELETE FROM customers WHERE id=?', [n]);
    const photo = String(customer?.foto_rumah || '');
    if (photo.startsWith('/assets/img/')) {
      const name = path.basename(photo.split('?')[0]);
      if (name.startsWith('customer-')) {
        const uploads = path.resolve(process.env.GOBILL_DATA_DIR || path.join(process.cwd(),'data'),'uploads');
        await fs.unlink(path.join(uploads,name)).catch(()=>{});
      }
    }
    return ok('Pelanggan berhasil dihapus.');
  } catch (e) {
    console.error('delete customer error', e);
    return fail('Gagal menghapus pelanggan.', 500);
  }
}
