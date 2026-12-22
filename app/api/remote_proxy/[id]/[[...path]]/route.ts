import { NextRequest } from 'next/server';
import { requireCap } from '@/lib/server/auth';
import { proxyRemote } from '@/lib/server/remote';
type Ctx={params:Promise<{id:string;path?:string[]}>};
async function handler(req:NextRequest,ctx:Ctx) {
  const me=await requireCap(req,'remote.customer'); if(me instanceof Response)return me;
  const params=await ctx.params;
  const route=`/api/remote_proxy/${params.id}/${(params.path||[]).join('/')}`;
  return proxyRemote(Number(params.id),me,req,route);
}
export const GET=handler;
export const POST=handler;
export const PUT=handler;
export const PATCH=handler;
export const DELETE=handler;
export const HEAD=handler;
