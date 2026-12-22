import { NextRequest } from 'next/server';
import { fail, requireUser } from '@/lib/server/auth';

export async function POST(req: NextRequest) {
  const u = await requireUser(req);
  if (u instanceof Response) return u;
  return fail('Nama aplikasi dan logo bersifat tetap.', 403);
}
