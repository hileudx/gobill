import { NextRequest } from 'next/server';
import { requireCap } from '@/lib/server/auth';
import { proxyRemote } from '@/lib/server/remote';
type Ctx={params:Promise<{id:string;path?:string[]}>};
async function handler(req:NextRequest,ctx:Ctx) {
  // Sesi GoBill + capability adalah jalur utama. Bila tidak ada
  // (request form/AJAX dari dokumen modem yang di-sandbox tidak
  // membawa cookie SameSite=Strict, dan preflight CORS tidak membawa
  // cookie sama sekali), proxyRemote masih bisa mengotorisasi lewat
  // token sesi remote di path; tanpa keduanya request ditolak 403.
  const me=await requireCap(req,'remote.customer');
  const params=await ctx.params;
  const route=`/api/remote_proxy/${params.id}/${(params.path||[]).join('/')}`;
  return proxyRemote(Number(params.id),me instanceof Response?null:me,req,route);
}
export const GET=handler;
export const POST=handler;
export const PUT=handler;
export const PATCH=handler;
export const DELETE=handler;
export const HEAD=handler;
export const OPTIONS=handler;
