import { NextRequest } from 'next/server';
import { queryAll } from '@/lib/server/db';
import { hasCapability, json, requireCap } from '@/lib/server/auth';

export async function GET(req: NextRequest) {
  const me = await requireCap(req, 'users.view');
  if (me instanceof Response) return me;
  const canManage = hasCapability(me, 'users.manage');
  // Hash password tidak pernah dipilih. Detail permission hanya untuk
  // pengelola (dipakai form edit); penonton cukup nama/username/role.
  const rows = await queryAll(
    canManage
      ? 'SELECT id, username, name, role, permissions FROM users ORDER BY name ASC, id ASC'
      : 'SELECT id, username, name, role FROM users ORDER BY name ASC, id ASC'
  );
  return json({ success: true, rows, meId: me.id, canManage });
}
