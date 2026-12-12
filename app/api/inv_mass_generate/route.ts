// @ts-nocheck
import { NextResponse } from 'next/server';
import { initDb, q, q1, run, getSetting } from '@/lib/server/db';
import { rupiah, waNormalizePhone, waRender, waDefaultTpl } from '@/lib/server/helpers';
import { requireRole, isNextResponse } from '@/lib/server/auth';
export const runtime = 'nodejs'; export const dynamic = 'force-dynamic';
export async function POST(req: Request) {
  await initDb();
  const me = await requireRole('super_admin'); if (isNextResponse(me)) return me;
  const b = await req.json().catch(() => ({}));
  const periode = String(b.periode||'').trim();
  if (!/^\d{4}-\d{2}$/.test(periode)) return NextResponse.json({ success:false, message:'Periode tidak valid.' }, { status:400 });
  const batas = String(b.batas_bayar||'').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(batas)) return NextResponse.json({ success:false, message:'Jatuh tempo tidak valid.' }, { status:400 });
  const scope = ['aktif','isolir','semua'].includes(b.scope) ? b.scope : 'aktif';
  const waOn = String(await getSetting('wa_enabled','0')) === '1';
  const waFlag = Number(b.wa||0) === 1 && waOn;
  const inScope = scope==='aktif' ? "('aktif')" : scope==='isolir' ? "('isolir')" : "('aktif','isolir')";
  const pendaftar = await q(`SELECT c.id, c.nama_pelanggan, c.whatsapp, p.harga FROM customers c JOIN packages p ON p.id=c.package_id WHERE c.status IN ${inScope} AND NOT EXISTS (SELECT 1 FROM invoices i WHERE i.customer_id=c.id AND i.periode_bulan=?) ORDER BY c.nama_pelanggan`, periode);
  const tpl = await getSetting('wa_tpl_tagihan','') || waDefaultTpl('wa_tpl_tagihan');
  let created=0, waOk=0, waNo=0;
  const cekN = async (nomor: string) => q1('SELECT id FROM invoices WHERE nomor_tagihan=?', nomor);
  const ins = async (...a: any[]) => run(`INSERT INTO invoices (nomor_tagihan, customer_id, periode_bulan, total_tagihan, tanggal_dibuat, batas_bayar, status) VALUES (?,?,?,?,date('now','localtime'),?,'unpaid') ON CONFLICT (nomor_tagihan) DO NOTHING`, ...a);
  for (const c of pendaftar as any[]) {
    const base = 'INV-'+periode.replace('-','')+'-'+c.id;
    let nomor = base, n = 1;
    while (await cekN(nomor)) { n++; nomor = base+'-'+n; if (n>1000) break; }
    const res:any = await ins(nomor, c.id, periode, Number(c.harga||0), batas);
    if (!res || !res.changes) { waNo++; continue; } // bentrok nomor (admin lain menang) — jangan dihitung dibuat, jangan antre WA
    created++;
    if (waFlag) {
      const target = waNormalizePhone(c.whatsapp||'');
      if (target) {
        const dup = await q1("SELECT 1 as x FROM wa_queue WHERE status='pending' AND tipe='tagihan' AND customer_id=? AND pesan LIKE ? LIMIT 1", c.id, '%'+nomor+'%');
        if (!dup) {
          await run(`INSERT INTO wa_queue (customer_id, tipe, target, pesan, status) VALUES (?,?,?,?, 'pending')`, c.id, 'tagihan', target, await waRender(tpl, { nama:c.nama_pelanggan, periode, nominal: rupiah(c.harga), nomor, jatuh_tempo: batas }));
          waOk++;
        } else waNo++;
      } else waNo++;
    }
  }
  const waInfo = waFlag ? `, WA diantrekan: ${waOk}${waNo?` (lewati ${waNo})`:''}` : (waOn ? ', WA tidak diantrekan' : ' (WA nonaktif)');
  return NextResponse.json({ success:true, message:`Tagihan massal periode ${periode}: ${created} tagihan dibuat${waInfo}.`, created, wa_queued: waOk, wa_skip: waNo });
}
