import net from 'node:net';
import http from 'node:http';
import { queryOne } from './db';
import { routerOS, rosTrap } from './routeros';
import type { SessionUser } from './auth';

export type RemoteLock = { user:string; username:string; targetIP:string; proxyHost:string; proxyPort:number; since:number };
type RemoteGlobal = typeof globalThis & { __gobillRemoteLocks?: Map<number,RemoteLock> };
const root=globalThis as RemoteGlobal;
const locks=root.__gobillRemoteLocks ||= new Map<number,RemoteLock>();
function alive(lock:RemoteLock){return Date.now()-lock.since<5*60*1000;}
function probe(host:string,port:number,timeout:number) {
  return new Promise<boolean>(resolve=>{
    const socket=net.createConnection({host,port});
    const timer=setTimeout(()=>{socket.destroy();resolve(false);},timeout);
    socket.once('connect',()=>{clearTimeout(timer);socket.destroy();resolve(true);});
    socket.once('error',()=>{clearTimeout(timer);resolve(false);});
  });
}
async function ensureNat(client: ReturnType<typeof routerOS>, remotePort:number,targetIP:string) {
  const rules=await client.comm('/ip/firewall/nat/print');
  const error=rosTrap(rules); if(error) throw new Error(`Gagal baca rule NAT router: ${error}`);
  const existing=rules.filter(r=>r.comment==='BILLING-REMOTE' && r['.id']);
  for(const stale of rules.filter(r=>String(r.comment||'').startsWith('BILLING-REMOTE-') && r['.id'])) await client.talk(['/ip/firewall/nat/remove',`=.id=${stale['.id']}`]);
  if(existing.length) {
    for(const duplicate of existing.slice(1)) await client.talk(['/ip/firewall/nat/remove',`=.id=${duplicate['.id']}`]);
    const result=await client.talk(['/ip/firewall/nat/set',`=.id=${existing[0]['.id']}`,'=action=dst-nat','=protocol=tcp',`=dst-port=${remotePort}`,`=to-addresses=${targetIP}`,'=to-ports=80','=disabled=no']);
    const trap=rosTrap(result); if(trap) throw new Error(`Gagal ubah rule remote: ${trap}`);
    return;
  }
  const result=await client.comm('/ip/firewall/nat/add',{chain:'dstnat',action:'dst-nat',protocol:'tcp','dst-port':String(remotePort),'to-addresses':targetIP,'to-ports':'80',comment:'BILLING-REMOTE'},['chain','action','protocol','dst-port','to-addresses','to-ports','comment']);
  const trap=rosTrap(result); if(trap) throw new Error(`Gagal buat rule remote: ${trap}`);
}
export async function startRemote(routerId:number,username:string,targetIP:string,user:SessionUser) {
  const router=await queryOne('SELECT * FROM routers WHERE id=?',[routerId]);
  if(!router) throw new Error('Router tidak ditemukan.');
  const existing=locks.get(routerId);
  if(existing && alive(existing)) return {success:false,locked:true,message:`Router "${router.lokasi_site || router.ip_address}" sedang diremote oleh ${existing.user} untuk pelanggan ${existing.username} sejak ${new Date(existing.since).toLocaleTimeString('id-ID',{hour:'2-digit',minute:'2-digit'})}. Silakan tunggu sampai selesai.`,lock:{user:existing.user,pppoe:existing.username,since:new Date(existing.since).toISOString()}};
  const client=routerOS(router,5000);
  if(!await client.connect()) throw new Error(`Gagal konek ke MikroTik ${router.ip_address}`);
  const remotePort=Number(router.remote_port || 22);
  try { await ensureNat(client,remotePort,targetIP); }
  finally { client.disconnect(); }
  const reachable=await probe(targetIP,80,1500);
  const proxyHost=reachable?'':String(router.ip_address);
  const proxyPort=reachable?0:remotePort;
  locks.set(routerId,{user:user.username,username,targetIP,proxyHost,proxyPort,since:Date.now()});
  const url=proxyHost ? `http://${proxyHost}:${proxyPort}` : `/api/remote_proxy/${routerId}/`;
  return {success:true,message:`Remote aktif: modem ${targetIP} dibuka lewat GoBill (${url}).`,port:remotePort,url,ip:targetIP,toPort:'80',router_id:routerId};
}
export async function releaseRemote(routerId:number,user:SessionUser) {
  const lock=locks.get(routerId);
  if(lock && !alive(lock)) locks.delete(routerId);
  const active=locks.get(routerId);
  if(active && active.user!==user.username && user.role!=='super_admin') return {success:false,locked:true,message:`Remote router ini sedang dipakai ${active.user} sejak ${new Date(active.since).toLocaleTimeString('id-ID',{hour:'2-digit',minute:'2-digit'})}. Hanya pemilik lock atau super_admin yang bisa melepasnya.`};
  locks.delete(routerId);
  return {success:true,message:'Remote selesai. Lock dilepas, rule NAT tetap statis di router.'};
}
export function getRemoteLock(routerId:number,user:SessionUser) {
  const lock=locks.get(routerId);
  if(!lock || !alive(lock) || (lock.user!==user.username && user.role!=='super_admin')) return null;
  return lock;
}
export async function proxyRemote(routerId:number,user:SessionUser,request:Request,path:string) {
  const lock=getRemoteLock(routerId,user);
  if(!lock) return Response.json({success:false,message:'Sesi remote tidak aktif. Klik Remote dulu.'},{status:403});
  const host=lock.proxyHost || lock.targetIP, port=lock.proxyPort || 80;
  const targetPath=(path || '/').replace(/^\/api\/remote_proxy\/\d+/,'') || '/';
  const query=new URL(request.url).search;
  const body=request.method==='GET'||request.method==='HEAD'?undefined:Buffer.from(await request.arrayBuffer());
  return new Promise<Response>(resolve=>{
    const headers:Record<string,string>={};
    request.headers.forEach((v,k)=>{if(!['host','connection','content-length','transfer-encoding'].includes(k.toLowerCase())) headers[k]=v;});
    headers.host=host;
    const outgoing=http.request({host,port,path:targetPath+query,method:request.method,headers,timeout:15000},incoming=>{
      const chunks:Buffer[]=[];
      incoming.on('data',(chunk:Buffer)=>chunks.push(Buffer.from(chunk)));
      incoming.on('end',()=>{
        const raw=Buffer.concat(chunks);
        const responseHeaders=new Headers();
        for(const [key,value] of Object.entries(incoming.headers)) if(value && !['transfer-encoding','connection','content-length'].includes(key.toLowerCase())) responseHeaders.set(key,Array.isArray(value)?value.join(', '):String(value));
        const contentType=String(incoming.headers['content-type']||'');
        let payload:Buffer=raw;
        if(contentType.includes('text/html')) {
          const prefix=`/api/remote_proxy/${routerId}`;
          payload=Buffer.from(raw.toString('utf8').replace(/="\//g,`="${prefix}/`).replace(/='\//g,`='${prefix}/`));
          responseHeaders.delete('content-encoding');
        }
        responseHeaders.set('content-length',String(payload.length));
        resolve(new Response(request.method==='HEAD'?null:new Uint8Array(payload),{status:incoming.statusCode||502,headers:responseHeaders}));
      });
    });
    outgoing.on('timeout',()=>outgoing.destroy(new Error('timeout')));
    outgoing.on('error',e=>resolve(Response.json({success:false,message:`Gagal menghubungi modem pelanggan (${host}:${port}): ${e.message}`},{status:502})));
    if(body) outgoing.write(body);
    outgoing.end();
  });
}
