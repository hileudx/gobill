// @ts-nocheck
import { NextResponse } from 'next/server';
import { initDb, q, q1, run } from '@/lib/server/db';
import { requireRole, isNextResponse } from '@/lib/server/auth';
export const runtime = 'nodejs'; export const dynamic = 'force-dynamic';
export async function POST(req: Request) {
  await initDb();
  const me = await requireRole('super_admin'); if (isNextResponse(me)) return me;
  const b = await req.json().catch(() => ({}));
  const csv = String(b.csv_data || '').trim();
  if (!csv) return NextResponse.json({ success:false, message:'Data CSV kosong.' }, { status:400 });
  const lines = csv.split(/\r?\n/).map((l:string)=>l.trim().replace(/^\uFEFF/, '')).filter((l:string)=>l && !/^nama,/i.test(l));
  const splitCsv = (line: string) => {
    const out: string[] = []; let cur = '', q = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (q) { if (ch === '"') { if (line[i+1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; }
      else if (ch === '"') q = true;
      else if (ch === ',') { out.push(cur.trim()); cur = ''; }
      else cur += ch;
    }
    out.push(cur.trim()); return out;
  };
  const routerMap:any = {}; (await q('SELECT id, lokasi_site FROM routers') as any[]).forEach((r:any)=>{ routerMap[(r.lokasi_site||'').toLowerCase()]=r.id; });
  const packageMap:any = {}; (await q('SELECT id, nama_paket FROM packages') as any[]).forEach((p:any)=>{ packageMap[(p.nama_paket||'').toLowerCase()]=p.id; });
  let created=0, skipped=0; const errors:string[]=[];
  const existing = new Set(((await q("SELECT pppoe_username FROM customers WHERE pppoe_username IS NOT NULL AND pppoe_username != ''") as any[]) || []).map((r:any)=>r.pppoe_username));
  const insCust = async (...a: any[]) => run(`INSERT INTO customers (nama_pelanggan, whatsapp, alamat, pppoe_username, router_id, package_id, status, status_koneksi) VALUES (?,?,?,?,?,?,?, 'offline')`, ...a);
  for (const line of lines) {
    const cols = splitCsv(line);
    if (cols.length < 2) { errors.push('Baris lewati (kurang kolom): '+line.slice(0,60)); skipped++; continue; }
    const [nama, whatsapp, alamat, pppoe, routerName, paketName, status] = cols;
    if (!nama || !pppoe) { errors.push('Lewati: nama/pppoe kosong: '+line.slice(0,60)); skipped++; continue; }
    if (existing.has(pppoe)) { errors.push('Lewati (pppoe sudah ada): '+pppoe); skipped++; continue; }
    const packageId = packageMap[(paketName||'').toLowerCase()];
    if (!packageId) { errors.push('Lewati (paket tidak dikenal): '+(paketName||'')+' untuk '+nama); skipped++; continue; }
    await insCust(nama, whatsapp||'', alamat||'', pppoe, routerMap[(routerName||'').toLowerCase()]||null, packageId, (status==='isolir'?'isolir':'aktif'));
    existing.add(pppoe); created++;
  }
  const warn = created ? ' PERINGATAN: pelanggan hanya dibuat di database — secret PPPoE di MikroTik BELUM dibuat, buat manual per pelanggan/router.' : '';
  return NextResponse.json({ success:true, message:`Impor selesai: ${created} ditambahkan, ${skipped} dilewati.${warn}`, created, skipped, errors: errors.slice(0,20) });
}
