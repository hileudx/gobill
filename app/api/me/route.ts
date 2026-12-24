import { NextRequest } from 'next/server';
import { queryOne } from '@/lib/server/db';
import { capabilityRegistry, fail, hasCapability, json, permissionDefs, requireUser } from '@/lib/server/auth';
import { todayJakarta } from '@/lib/server/time';

export async function GET(req: NextRequest) {
  const u = await requireUser(req);
  if (u instanceof Response) return u;
  // Hari ini Asia/Jakarta dari aplikasi sebagai parameter (bukan
  // CURRENT_DATE/date('now','localtime') yang ikut timezone server/DB).
  // Perbandingan string tanggal berlaku untuk kolom TEXT di ketiga engine.
  const today = todayJakarta();
  const berjalanWhere = "WHERE i.status NOT IN ('paid','lunas') AND substr(i.batas_bayar,1,10) >= ?";
  const nunggakWhere = "WHERE i.status NOT IN ('paid','lunas') AND substr(i.batas_bayar,1,10) < ?";

  async function countInv(where: string) {
    try {
      const row = await queryOne('SELECT COUNT(*) as c FROM invoices i ' + where, [today]);
      return Number(row?.c || 0);
    } catch { return 0; }
  }

  const perms = capabilityRegistry.filter(c => hasCapability(u, c.key)).map(c => c.key);
  return json({
    success: true,
    user: { id: u.id, username: u.username, name: u.name, role: u.role },
    permissions: perms,
    permissionDefs: permissionDefs(),
    // Badge tagihan hanya untuk yang berhak melihat tagihan (sidebar pun
    // menyembunyikan menunya); user lain menerima null.
    invoiceCounts: hasCapability(u, 'invoices.view')
      ? { berjalan: await countInv(berjalanWhere), nunggak: await countInv(nunggakWhere) }
      : null,
  });
}
