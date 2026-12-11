// @ts-nocheck
import { NextResponse } from 'next/server';
import { initDb, q1, run, getSetting } from '@/lib/server/db';
import { requireUser, requireRole, isNextResponse } from '@/lib/server/auth';
import { waNormalizePhone, waRender, waDefaultTpl, nowLocal } from '@/lib/server/helpers';
import { RouterOSClient } from '@/lib/server/routeros';
import { decryptRouter } from '@/lib/server/crypto';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
export const runtime = 'nodejs'; export const dynamic = 'force-dynamic';
// Foto rumah pelanggan (opsional): disimpan di data/uploads, ditampilkan via /assets/img/<file>
function fotoExtOf(mime: string, name: string) {
  const byMime: Record<string, string> = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/gif': '.gif', 'image/webp': '.webp' };
  if (byMime[mime]) return byMime[mime];
  const e = path.extname(String(name || '')).toLowerCase();
  return ({ '.png': '.png', '.jpg': '.jpg', '.jpeg': '.jpg', '.gif': '.gif', '.webp': '.webp' } as Record<string, string>)[e] || '';
}
async function simpanFotoRumah(file: any): Promise<{ rel: string } | { error: string }> {
  const mime = String(file?.type || '');
  const ext = fotoExtOf(mime, String(file?.name || ''));
  if (!ext) return { error: 'Format foto rumah tidak valid (PNG/JPG/GIF/WebP).' };
  const buf = Buffer.from(await file.arrayBuffer());
  if (!buf.length || buf.length > 5 * 1024 * 1024) return { error: 'Ukuran foto rumah maks 5 MB.' };
  const dir = path.join(process.cwd(), 'data', 'uploads');
  fs.mkdirSync(dir, { recursive: true });
  const namaFile = 'rumah-' + Date.now() + '-' + crypto.randomUUID().slice(0, 8) + ext;
  fs.writeFileSync(path.join(dir, namaFile), buf);
  return { rel: '/assets/img/' + namaFile };
}

export async function POST(req: Request) {
  await initDb();
  const me = await requireUser(); if (isNextResponse(me)) return me;
  const ct = req.headers.get('content-type') || '';
  let b: any = {};
  let fotoFile: any = null;
  if (ct.includes('multipart/form-data')) {
    const fd = await req.formData().catch(() => null);
    if (!fd) return NextResponse.json({ success:false, message:'Data form tidak valid.' }, { status:400 });
    for (const [k, v] of fd.entries()) { if (k === 'foto_rumah') fotoFile = v; else b[k] = String(v); }
  } else {
    b = await req.json().catch(() => ({}));
  }
  if (b.id) {
    if (me.role !== 'super_admin') return NextResponse.json({ success:false, message:'Akses ditolak' }, { status:403 });
    let fotoBaru: string | null = null;
    if (fotoFile && typeof fotoFile === 'object' && typeof fotoFile.arrayBuffer === 'function' && fotoFile.size > 0) {
      const r = await simpanFotoRumah(fotoFile);
      if ('error' in r) return NextResponse.json({ success:false, message: r.error }, { status:400 });
      fotoBaru = r.rel;
    }
    if (fotoBaru) {
      await run(`UPDATE customers SET nama_pelanggan=?, alamat=?, whatsapp=?, router_id=?, package_id=?, status=?, foto_rumah=? WHERE id=?`,
        (b.name||'').trim(), b.address||'', b.phone||'', b.router_id ? Number(b.router_id) : null, Number(b.package_id), (b.status==='isolir'?'isolir':'aktif'), fotoBaru, Number(b.id));
    } else {
      await run(`UPDATE customers SET nama_pelanggan=?, alamat=?, whatsapp=?, router_id=?, package_id=?, status=? WHERE id=?`,
        (b.name||'').trim(), b.address||'', b.phone||'', b.router_id ? Number(b.router_id) : null, Number(b.package_id), (b.status==='isolir'?'isolir':'aktif'), Number(b.id));
    }
    return NextResponse.json({ success:true, message:'Pelanggan berhasil diubah.' });
  }
  const nama = (b.name||'').trim();
  let pppoe = (b.username_pppoe||'').trim();
  const routerId = b.router_id ? Number(b.router_id) : null;
  const packageId = Number(b.package_id);
  if (!nama || !packageId) return NextResponse.json({ success:false, message:'Nama dan paket wajib diisi.' }, { status:400 });
  if (!pppoe) {
    const base = nowLocal().replace(/[-: ]/g,'');
    pppoe = base; let n = 1;
    while (await q1('SELECT id FROM customers WHERE pppoe_username=?', pppoe)) { n++; pppoe = base+n; if (n>1000) break; }
  }
  if (await q1('SELECT id FROM customers WHERE pppoe_username=?', pppoe)) return NextResponse.json({ success:false, message:'Username PPPoE sudah dipakai pelanggan lain.' }, { status:400 });
  let fotoRel: string | null = null;
  if (fotoFile && typeof fotoFile === 'object' && typeof fotoFile.arrayBuffer === 'function' && fotoFile.size > 0) {
    const r = await simpanFotoRumah(fotoFile);
    if ('error' in r) return NextResponse.json({ success:false, message: r.error }, { status:400 });
    fotoRel = r.rel;
  }
  const info = await run(`INSERT INTO customers (nama_pelanggan, alamat, whatsapp, pppoe_username, router_id, package_id, status, status_koneksi, foto_rumah) VALUES (?,?,?,?,?,?, 'aktif', 'offline', ?)`,
    nama, b.address||'', b.phone||'', pppoe, routerId, packageId, fotoRel);
  let mikrotikMsg = '';
  if (routerId) {
    try {
      const router = decryptRouter(await q1('SELECT * FROM routers WHERE id=?', routerId));
      const pkg = await q1('SELECT profile_mikrotik FROM packages WHERE id=?', packageId);
      const profile = pkg?.profile_mikrotik || 'default';
      if (!router) {
        mikrotikMsg = ' Router tidak ditemukan \u2014 secret PPPoE belum dibuat.';
      } else {
        const api = new RouterOSClient({ host: router.ip_address, port: router.api_port||8728, user: router.api_username, password: router.api_password, timeout: 8000 });
        const ok = await api.connect().catch(() => false);
        if (!ok) { api.disconnect(); mikrotikMsg = ` Gagal konek MikroTik (${router.ip_address}) \u2014 secret PPPoE belum dibuat, buat manual.`; }
        else {
          try {
            const exist = await api.comm('/ppp/secret/print', { '?name': pppoe });
            if ((exist||[]).some((r:any)=>r && r.name)) {
              mikrotikMsg = ` Secret PPPoE "${pppoe}" sudah ada di MikroTik, dipakai ulang.`;
            } else {
              let pw = (b.password_pppoe||'').trim() || pppoe;
              const add = await api.comm('/ppp/secret/add', { name: pppoe, password: pw, service: 'pppoe', profile, comment: nama });
              const trap = (add||[]).find((r:any)=>r && (r['!trap']||r['!fatal']));
              mikrotikMsg = trap ? ` Gagal buat secret di MikroTik: ${trap.message||'error'} \u2014 buat manual.` : ` Secret PPPoE dibuat di MikroTik (profile: ${profile}, password: ${pw}).`;
            }
          } catch (e:any) { mikrotikMsg = ` Gagal perintah ke MikroTik (${e.message||e}) \u2014 secret PPPoE belum dibuat.`; }
          api.disconnect();
        }
      }
    } catch (e:any) { mikrotikMsg = ` Gagal MikroTik (${e.message||e}) \u2014 secret PPPoE belum dibuat.`; }
  }
  const waTarget = waNormalizePhone(b.phone||'');
  let waInfo = '';
  if (waTarget && String(await getSetting('wa_enabled','0')) === '1') {
    const tpl = await getSetting('wa_tpl_aktivasi','') || waDefaultTpl('wa_tpl_aktivasi');
    await run(`INSERT INTO wa_queue (customer_id, tipe, target, pesan, status) VALUES (?,?,?,?, 'pending')`, info.lastInsertRowid, 'aktivasi', waTarget, await waRender(tpl, { nama, ppp: pppoe }));
    waInfo = ', WA aktivasi diantrekan';
  }
  return NextResponse.json({ success:true, message:`Pelanggan ditambahkan (PPPoE: ${pppoe})${mikrotikMsg}${waInfo}` });
}
