import { NextRequest } from 'next/server';
import { queryOne } from '@/lib/server/db';
import { capabilityRegistry, fail, hasCapability, json, permissionDefs, requireUser } from '@/lib/server/auth';

export async function GET(req: NextRequest) {
  const u = await requireUser(req);
  if (u instanceof Response) return u;
  const isPg = !!(process.env.SUPABASE_DB_URL || process.env.DATABASE_URL) && process.env.GOBILL_FORCE_SQLITE !== '1' && !process.env.TURSO_DATABASE_URL;
  const berjalanWhere = isPg
    ? "WHERE i.status NOT IN ('paid','lunas') AND (i.batas_bayar::date >= CURRENT_DATE)"
    : "WHERE i.status NOT IN ('paid','lunas') AND substr(i.batas_bayar,1,10) >= date('now','localtime')";
  const nunggakWhere = isPg
    ? "WHERE i.status NOT IN ('paid','lunas') AND (i.batas_bayar::date < CURRENT_DATE)"
    : "WHERE i.status NOT IN ('paid','lunas') AND substr(i.batas_bayar,1,10) < date('now','localtime')";

  async function countInv(where: string) {
    try {
      const row = await queryOne('SELECT COUNT(*) as c FROM invoices i ' + where);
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
