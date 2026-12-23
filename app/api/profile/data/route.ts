import { NextRequest } from 'next/server';
import { json, requireUser } from '@/lib/server/auth';

export async function GET(req: NextRequest) {
  const u = await requireUser(req);
  if (u instanceof Response) return u;
  return json({ success: true, user: { id: u.id, username: u.username, name: u.name, role: u.role } });
}
