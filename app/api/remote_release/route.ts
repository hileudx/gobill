import { NextRequest } from 'next/server';
import { json, requireCap } from '@/lib/server/auth';
import { releaseRemote } from '@/lib/server/remote';
export async function POST(req: NextRequest) {
  const me=await requireCap(req,'remote.customer'); if(me instanceof Response)return me;
  const b=await req.json().catch(()=>({} as any));
  return json(await releaseRemote(Number(b.router_id||0),me));
}
