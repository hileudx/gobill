import { NextRequest } from 'next/server';
import { getSetting, queryAll } from '@/lib/server/db';
import { json, requireCap } from '@/lib/server/auth';

function monthLocal() { return new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Jakarta',year:'numeric',month:'2-digit'}).format(new Date()).slice(0,7); }
function validDate(s:string) { return /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00`)); }
export async function GET(req: NextRequest) {
  const u = await requireCap(req,'invoices.mass'); if (u instanceof Response) return u;
  const q=new URL(req.url).searchParams;
  let period=q.get('periode') || ''; if (!/^\d{4}-\d{2}$/.test(period)) period=monthLocal();
  let scope=q.get('scope') || 'aktif'; if (!['aktif','isolir','semua'].includes(scope)) scope='aktif';
  const dueDay=Math.max(1,Math.min(28,Number(await getSetting('batas_bayar_tgl','11')) || 11));
  let due=q.get('batas') || ''; if (!validDate(due)) due=`${period}-${String(dueDay).padStart(2,'0')}`;
  const periodRows=await queryAll('SELECT DISTINCT periode_bulan as p FROM invoices ORDER BY periode_bulan DESC LIMIT 24');
  const opts=new Set(periodRows.map(r=>String(r.p))); opts.add(monthLocal());
  const statuses=scope==='semua'?['aktif','isolir']:[scope];
  const ph=statuses.map(()=>'?').join(',');
  const belum=await queryAll(`SELECT c.id,c.nama_pelanggan,c.whatsapp,c.status as cstatus,p.nama_paket,p.harga FROM customers c JOIN packages p ON p.id=c.package_id WHERE c.status IN (${ph}) AND NOT EXISTS (SELECT 1 FROM invoices i WHERE i.customer_id=c.id AND i.periode_bulan=?) ORDER BY c.nama_pelanggan`,[...statuses,period]);
  const total=belum.reduce((sum,row)=>sum+Number(row.harga||0),0);
  // Penerima WA = nomor valid (normalisasi sama dengan jalur antrean).
  const waCount=belum.filter(row=>{ let d=String(row.whatsapp||'').replace(/\D/g,''); if(d.startsWith('0')) d='62'+d.slice(1); return d.length>=9&&d.length<=16; }).length;
  return json({success:true,periode:period,batas:due,scope,opts:[...opts].sort().reverse(),tglDefault:dueDay,waOn:(await getSetting('wa_enabled','0'))==='1',count:belum.length,belum,belumTotal:total,waCount});
}
