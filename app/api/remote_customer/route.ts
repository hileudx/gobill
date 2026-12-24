import { NextRequest } from 'next/server';
import { queryOne } from '@/lib/server/db';
import { json, requireCap, sanitizeOperatorMessage, serverError } from '@/lib/server/auth';
import { routerOS } from '@/lib/server/routeros';
import { startRemote } from '@/lib/server/remote';
export async function POST(req: NextRequest) {
  const me=await requireCap(req,'remote.customer'); if(me instanceof Response)return me;
  const b=await req.json().catch(()=>({} as any));
  const customerId=Number(b.customer_id||0);
  let username=String(b.username||'');
  let routerId=Number(b.router_id||0);
  let targetIP='';
  if(customerId) {
    const customer=await queryOne('SELECT * FROM customers WHERE id=?',[customerId]);
    if(!customer)return json({success:false,message:'Pelanggan tidak ditemukan.'});
    username=String(customer.pppoe_username||''); targetIP=String(customer.ip||'');
    routerId=Number(customer.router_id||0);
    if(!routerId)return json({success:false,message:'Router pelanggan belum diset.'});
    if(!targetIP)return json({success:false,message:'IP pelanggan belum tersinkron (pelanggan offline?). Jalankan sinkronisasi dulu.'});
  } else if(!username || !routerId) return json({success:false,message:'Parameter tidak valid.'});
  if(!customerId) {
    const router=await queryOne('SELECT * FROM routers WHERE id=?',[routerId]);
    if(!router)return json({success:false,message:'Router tidak ditemukan.'});
    const client=routerOS(router,5000);
    if(!await client.connect())return json({success:false,message:'Gagal konek ke MikroTik.'});
    try {
      const active=await client.comm('/ppp/active/print',{ '?name':username },['?name']);
      const session=active.find(row=>row.name===username);
      if(!session?.address)return json({success:false,message:`Session ${username} tidak aktif saat ini.`});
      targetIP=String(session.address);
    } catch(e:any) {
      const msg = String(e?.message || '');
      if (/^(Timeout|Koneksi MikroTik|MikroTik tidak terhubung|Respons MikroTik)/.test(msg))
        return json({success:false,message:sanitizeOperatorMessage(msg)});
      return serverError('[remote_customer active]', e, 'Gagal membaca sesi aktif MikroTik.');
    }
    finally { client.disconnect(); }
  }
  try { return json(await startRemote(routerId,username,targetIP,me)); }
  catch(e:any) {
      // Pesan operator yang bisa ditindaklanjuti dipertahankan (IP/host
      // disaring); error tak dikenal generik, detail di log server.
      const msg = String(e?.message || '');
      if (/^(Router tidak ditemukan|Port remote|Gagal (baca|hapus|buat|matikan) rule|Gagal konek ke MikroTik|IP pelanggan kosong|Sesi remote dibatalkan|Timeout|Koneksi MikroTik|MikroTik tidak terhubung|Respons MikroTik|GOBILL_SERVER_IP)/.test(msg))
        return json({success:false,message:sanitizeOperatorMessage(msg)});
      return serverError('[remote_customer start]', e, 'Gagal membuka remote.');
    }
}
