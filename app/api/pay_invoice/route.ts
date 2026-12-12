// @ts-nocheck
import { NextResponse } from 'next/server';
import { initDb, q1, tx, getSetting } from '@/lib/server/db';
import { rupiah, waNormalizePhone, waRender, waDefaultTpl, nowLocal } from '@/lib/server/helpers';
import { RouterOSClient } from '@/lib/server/routeros';
import { waSend } from '@/lib/server/services';
import { decryptRouter } from '@/lib/server/crypto';
import { requireRole, isNextResponse } from '@/lib/server/auth';
export const runtime = 'nodejs'; export const dynamic = 'force-dynamic';
export async function POST(req: Request) {
  await initDb();
  const me = await requireRole('super_admin'); if (isNextResponse(me)) return me;
  const b = await req.json().catch(() => ({}));
  const id = Number(b.invoice_id||0);
  if (!id) return NextResponse.json({ success:false, message:'invoice_id tidak valid' }, { status:400 });
  const inv = await q1(`SELECT i.*, c.pppoe_username, c.router_id, c.nama_pelanggan, c.whatsapp, c.id as customer_id, p.profile_mikrotik FROM invoices i JOIN customers c ON c.id=i.customer_id LEFT JOIN packages p ON p.id=c.package_id WHERE i.id=?`, id);
  if (!inv) return NextResponse.json({ success:false, message:'Tagihan tidak ditemukan' }, { status:404 });
  if (['paid','lunas'].includes(inv.status)) return NextResponse.json({ success:false, message:'Tagihan sudah lunas' });
  try {
    await tx([
      ["UPDATE invoices SET status='paid', tanggal_lunas=datetime('now','localtime') WHERE id=?", id],
      [`INSERT INTO payments (invoice_id, nominal_bayar, tanggal_bayar, diproses_oleh, keterangan) VALUES (?,?,datetime('now','localtime'),?,?)`, id, inv.total_tagihan, me.id, 'Pelunasan via admin'],
      ["UPDATE customers SET status='aktif' WHERE id=?", inv.customer_id],
    ]);
  } catch (e:any) {
    return NextResponse.json({ success:false, message:'Gagal update DB: '+e.message }, { status:500 });
  }
  let mikrotikMsg = 'DB updated, skip MikroTik (router tidak diset).';
  if (inv.router_id) {
    const router = decryptRouter(await q1('SELECT * FROM routers WHERE id=?', inv.router_id));
    if (router) {
      const api = new RouterOSClient({ host: router.ip_address, port: router.api_port||8728, user: router.api_username, password: router.api_password, timeout: 5000 });
      const ok = await api.connect();
      if (ok) {
        try {
          const resp:any[] = await api.comm('/ppp/secret/set', { numbers: inv.pppoe_username, profile: inv.profile_mikrotik||'default', disabled: 'no' });
          const bad = (resp||[]).find((r:any) => r && (r['!trap'] || r['!fatal']));
          if (bad) throw new Error(bad.message || 'ditolak router (!trap)');
          mikrotikMsg = `Pelanggan ${inv.pppoe_username} diaktifkan (profile: ${inv.profile_mikrotik||'default'}).`;
        } catch (e:any) { mikrotikMsg = 'Gagal perintah ke MikroTik ('+e.message+'). Aktifkan manual.'; }
        api.disconnect();
      } else mikrotikMsg = 'Gagal konek ke MikroTik, tapi DB sudah lunas. Aktifkan manual.';
    }
  }
  let waMsg = '';
  try {
    const target = waNormalizePhone(inv.whatsapp||'');
    if (target && String(await getSetting('wa_enabled','0')) === '1') {
      const tpl = await getSetting('wa_tpl_kwitansi','') || waDefaultTpl('wa_tpl_kwitansi');
      const msg = await waRender(tpl, { nama: inv.nama_pelanggan, periode: inv.periode_bulan||'-', nominal: rupiah(inv.total_tagihan), nomor: inv.nomor_tagihan, tanggal_lunas: nowLocal(), admin: me.name||me.username });
      const r = await waSend(target, msg, inv.customer_id, 'kwitansi');
      waMsg = r.ok ? ' Kwitansi WA terkirim.' : (r.skipped ? '' : ` (WA gagal: ${r.message})`);
    }
  } catch {}
  return NextResponse.json({ success:true, message:'Tagihan dilunasi. '+mikrotikMsg+waMsg });
}
