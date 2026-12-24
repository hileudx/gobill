import { NextRequest } from 'next/server';
import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import crypto from 'node:crypto';
import { queryAll, queryExec, queryOne, getSetting } from '@/lib/server/db';
import { fail, hasCapability, json, ok, requireUser } from '@/lib/server/auth';
import { applyPppoeEnsure, applyPppoeMigrate, enqueueSyncJob, encryptSyncPassword } from '@/lib/server/sync';
import { enqueueWa, renderWa, waTemplate } from '@/lib/server/wa';
import { customerFilter } from '@/lib/server/customer-filter';
import { nowJakarta, pppoeUsernameJakarta } from '@/lib/server/time';

export const runtime = 'nodejs';
const MAX_PHOTO = 5 * 1024 * 1024;

function normalizePhone(phone: string) {
  let digits = phone.replace(/\D/g, '');
  if (digits.startsWith('0')) digits = '62' + digits.slice(1);
  return digits;
}
function imageExt(buf: Buffer) {
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) return 'png';
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.length >= 6 && ['GIF87a','GIF89a'].includes(buf.subarray(0,6).toString())) return 'gif';
  if (buf.length >= 12 && buf.subarray(0,4).toString() === 'RIFF' && buf.subarray(8,12).toString() === 'WEBP') return 'webp';
  return '';
}
async function savePhoto(file: File | null) {
  if (!file || !file.size) return '';
  if (file.size > MAX_PHOTO) throw new Error('Ukuran foto rumah maks 5 MB.');
  const buf = Buffer.from(await file.arrayBuffer());
  const ext = imageExt(buf);
  if (!ext) throw new Error('Format foto rumah tidak valid (PNG/JPG/GIF/WebP).');
  // Re-encode ke WebP: membuang EXIF (termasuk GPS) dan payload polyglot;
  // metadata tidak ikut tanpa withMetadata(). Nama file dari CSPRNG.
  const out = await sharp(buf, { animated: false }).rotate().webp({ quality: 85 }).toBuffer();
  const name = `customer-${crypto.randomBytes(16).toString('hex')}.webp`;
  const dir = path.resolve(process.env.GOBILL_DATA_DIR || path.join(process.cwd(), 'data'), 'uploads');
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, name), out, { mode: 0o600 });
  return `/assets/img/${name}`;
}
async function getPayload(req: NextRequest) {
  const type = req.headers.get('content-type') || '';
  if (type.includes('multipart/form-data')) {
    const form = await req.formData();
    const value = (key: string) => String(form.get(key) || '');
    const photo = form.get('foto_rumah');
    return {
      data: { id:value('id'), name:value('name'), address:value('address'), phone:value('phone'), username_pppoe:value('username_pppoe'), password_pppoe:value('password_pppoe'), router_id:value('router_id'), package_id:value('package_id'), status:value('status') },
      photo: photo instanceof File ? photo : null,
    };
  }
  return { data: await req.json().catch(() => ({} as any)), photo: null as File | null };
}
async function waOwner(phone: string, excludeId: number) {
  const norm = normalizePhone(phone);
  if (!norm) return '';
  const customers = await queryAll("SELECT id,nama_pelanggan,whatsapp FROM customers WHERE id<>? AND whatsapp IS NOT NULL AND whatsapp<>''", [excludeId]);
  const row = customers.find(c => normalizePhone(String(c.whatsapp || '')) === norm);
  return row ? String(row.nama_pelanggan || '') : '';
}
export async function GET(req: NextRequest) {
  const u = await requireUser(req);
  if (u instanceof Response) return u;
  if (!hasCapability(u, 'customers.view')) return fail('Akses ditolak.', 403);
  const url = new URL(req.url);
  const { whereSql, params } = customerFilter(url.searchParams);
  const perPage = 25;
  let page = Math.max(1, Number(url.searchParams.get('page') || 1));
  const count = await queryOne('SELECT COUNT(*) as c FROM customers c' + whereSql, params);
  const total = Number(count?.c || 0);
  const totalPages = Math.max(1, Math.ceil(total / perPage));
  page = Math.min(page, totalPages);
  const rows = await queryAll("SELECT c.*, p.nama_paket as package_name, p.harga as package_price, r.lokasi_site as router_name, (SELECT COUNT(*) FROM sync_jobs sj WHERE sj.customer_id=c.id AND sj.status IN ('pending','failed')) as sync_pending FROM customers c LEFT JOIN packages p ON p.id=c.package_id LEFT JOIN routers r ON r.id=c.router_id" + whereSql + ' ORDER BY c.id DESC LIMIT ? OFFSET ?', [...params, perPage, (page - 1) * perPage]);
  // Hanya id + label lokasi: IP/status router tidak dikirim ke pemegang
  // customers.view. Label kosong diganti fallback server (bukan IP).
  const routerRows = await queryAll('SELECT id,lokasi_site FROM routers ORDER BY lokasi_site ASC,id DESC');
  const routers = routerRows.map((r: any) => ({ id: r.id, lokasi_site: String(r.lokasi_site || '').trim() || `Router #${r.id}` }));
  for (const row of rows) {
    if (row.router_id && !String(row.router_name || '').trim()) row.router_name = `Router #${row.router_id}`;
  }
  const packages = await queryAll("SELECT * FROM packages WHERE COALESCE(tipe,'pppoe') <> 'hotspot' ORDER BY nama_paket ASC");
  return json({ success:true, rows, total, page, perPage, routers, packages });
}

export async function POST(req: NextRequest) {
  const u = await requireUser(req);
  if (u instanceof Response) return u;
  if (!hasCapability(u, 'customers.register') && !hasCapability(u, 'customers.edit')) return fail('Akses ditolak.', 403);
  let payload;
  try { payload = await getPayload(req); }
  catch (e: any) { return fail(e?.message || 'Data form tidak valid.', 400); }
  const m = payload.data;
  const id = Number(m.id || 0);
  if (id && !hasCapability(u, 'customers.edit')) return fail('Akses ditolak.', 403);
  if (!id && !hasCapability(u, 'customers.register')) return fail('Akses ditolak.', 403);
  const name = String(m.name || m.nama_pelanggan || '').trim();
  const address = String(m.address || m.alamat || '');
  const phone = String(m.phone || m.whatsapp || '');
  const routerId = Number(m.router_id || 0);
  const packageId = Number(m.package_id || 0);
  let status = String(m.status || 'aktif');
  if (status !== 'aktif' && status !== 'isolir') status = 'aktif';
  let pppoe = String(m.username_pppoe || m.pppoe_username || '').trim();
  let passwordPppoe = String(m.password_pppoe || '');
  if (!name || !packageId) return fail('Nama dan paket wajib diisi.', 400);
  if (!Number.isInteger(packageId) || packageId <= 0) return fail('Paket tidak valid.', 400);
  if (routerId && (!Number.isInteger(routerId) || routerId <= 0)) return fail('Router tidak valid.', 400);
  try {
    // Paket/router harus benar ada (dan paket bukan paket hotspot):
    // sebelumnya ID asal lolos dan pelanggan tersimpan menggantung.
    const pkg = await queryOne('SELECT id, tipe FROM packages WHERE id=?', [packageId]);
    if (!pkg) return fail('Paket tidak ditemukan.', 400);
    if (String(pkg.tipe || 'pppoe') === 'hotspot') return fail('Paket yang dipilih adalah paket hotspot, bukan paket PPPoE pelanggan.', 400);
    if (routerId) {
      const routerRow = await queryOne('SELECT id FROM routers WHERE id=?', [routerId]);
      if (!routerRow) return fail('Router tidak ditemukan.', 400);
    }
    if (pppoe) {
      const existing = await queryOne('SELECT id FROM customers WHERE pppoe_username=?' + (id ? ' AND id<>?' : ''), id ? [pppoe,id] : [pppoe]);
      if (existing) return fail('Username PPPoE sudah dipakai pelanggan lain.', 400);
    } else if (!id) {
      // Username otomatis format YYYYMMDDHHMMSS (keputusan pemilik);
      // geser per detik bila detik yang sama sudah dipakai pelanggan lain.
      for (let offset = 0; ; offset += 1000) {
        pppoe = pppoeUsernameJakarta(offset);
        const clash = await queryOne('SELECT id FROM customers WHERE lower(pppoe_username)=lower(?)', [pppoe]);
        if (!clash) break;
      }
    }
    const owner = await waOwner(phone, id);
    if (owner) return fail(`Nomor WhatsApp sudah terdaftar atas nama ${owner}.`, 400);

    let photoUrl = '';
    try { photoUrl = await savePhoto(payload.photo); }
    catch (e: any) { return fail(e?.message || 'Gagal simpan foto.', 400); }

    if (id) {
      const old = await queryOne('SELECT router_id,pppoe_username FROM customers WHERE id=?', [id]);
      if (!old) return fail('Pelanggan tidak ditemukan.', 404);
      // Username kosong pada edit tidak boleh tersimpan (secret lama jadi
      // yatim): pertahankan username lama, atau buat baru bila memang kosong.
      if (!pppoe) pppoe = String(old.pppoe_username || '').trim() || pppoeUsernameJakarta();
      if (photoUrl) {
        await queryExec('UPDATE customers SET nama_pelanggan=?,alamat=?,whatsapp=?,router_id=?,package_id=?,status=?,pppoe_username=?,foto_rumah=? WHERE id=?', [name,address,phone,routerId || null,packageId,status,pppoe,photoUrl,id]);
      } else {
        await queryExec('UPDATE customers SET nama_pelanggan=?,alamat=?,whatsapp=?,router_id=?,package_id=?,status=?,pppoe_username=? WHERE id=?', [name,address,phone,routerId || null,packageId,status,pppoe,id]);
      }
      // Edit = migrasi secret (T5): secret baru dibuat/diaktifkan sesuai
      // paket, password PPPoE baru diterapkan, status isolir memutus sesi,
      // lalu secret lama (username/router berubah) dinonaktifkan+dihapus.
      // Kegagalan MikroTik dicatat ke outbox untuk di-retry cron.
      const migrated = await applyPppoeMigrate(id, Number(old.router_id || 0), String(old.pppoe_username || ''), passwordPppoe);
      let microMsg = ' ' + migrated.message;
      if (!migrated.ok) {
        await enqueueSyncJob('pppoe_migrate', {
          customer_id: id,
          old_router_id: Number(old.router_id || 0),
          old_username: String(old.pppoe_username || ''),
          password_enc: encryptSyncPassword(passwordPppoe),
        }, { customerId: id, routerId: routerId || Number(old.router_id || 0), dedupKey: `pppoe_migrate:${id}` })
          .catch(e => console.error('[customers edit] enqueue sync gagal', e));
        microMsg += ' Dijadwalkan sinkronisasi ulang otomatis; lihat menu Cron.';
      }
      // Secret baru yang dibuat saat edit: password default sama dengan
      // username (keputusan pemilik), kecuali operator memberi password.
      if (migrated.createdSecret && !passwordPppoe) {
        microMsg += ` Secret PPPoE baru dibuat; passwordnya sama dengan username (${pppoe}).`;
      }
      return ok('Pelanggan berhasil diubah.' + microMsg);
    }

    // Keputusan pemilik (2026-12-24): password PPPoE pelanggan baru yang
    // dibuat otomatis SAMA dengan username-nya (username otomatis format
    // YYYYMMDDHHMMSS; username manual pun password defaultnya mengikuti
    // username itu). Password eksplisit yang berbeda tetap dihormati.
    // Kosong/sama-username diteruskan kosong agar secret lama yang sudah
    // ada di MikroTik passwordnya tidak ditimpa.
    const defaultPw = !passwordPppoe || passwordPppoe === pppoe;
    if (defaultPw) passwordPppoe = '';
    const saved = await queryExec("INSERT INTO customers (nama_pelanggan,alamat,whatsapp,pppoe_username,router_id,package_id,status,status_koneksi,foto_rumah,created_at) VALUES (?,?,?,?,?,?,'aktif','offline',?,?)", [name,address,phone,pppoe,routerId || null,packageId,photoUrl || null,nowJakarta()]);
    let microMsg = '';
    if (routerId) {
      const ensured = await applyPppoeEnsure(saved.lastInsertId, passwordPppoe);
      microMsg = ' ' + ensured.message;
      if (ensured.ok && ensured.createdSecret && defaultPw) {
        microMsg += ` Password PPPoE sama dengan username (${pppoe}).`;
      } else if (ensured.ok && !ensured.createdSecret && defaultPw) {
        microMsg += ' Secret PPPoE sudah ada di MikroTik; password lamanya tidak diubah.';
      }
      if (!ensured.ok) {
        await enqueueSyncJob('pppoe_ensure', {
          customer_id: saved.lastInsertId,
          password_enc: encryptSyncPassword(passwordPppoe),
        }, { customerId: saved.lastInsertId, routerId, dedupKey: `pppoe_ensure:${saved.lastInsertId}` })
          .catch(e => console.error('[customers create] enqueue sync gagal', e));
        microMsg += ' Dijadwalkan sinkronisasi ulang otomatis; lihat menu Cron.';
        if (defaultPw) {
          microMsg += ` Password PPPoE yang akan dipasang sama dengan username (${pppoe}).`;
        }
      }
    } else {
      microMsg = ` Secret PPPoE belum dibuat (router belum dipilih); saat secret pertama kali dibuat, passwordnya sama dengan username (${pppoe}).`;
    }
    let waInfo = '';
    if ((await getSetting('wa_enabled','0')) === '1' && normalizePhone(phone)) {
      const template = await waTemplate('wa_tpl_aktivasi');
      const message = await renderWa(template, { nama: name, ppp: pppoe });
      const queued = await enqueueWa({
        customerId: saved.lastInsertId, tipe: 'aktivasi',
        target: normalizePhone(phone), pesan: message,
        dedupKey: `aktivasi:${saved.lastInsertId}`,
      }).catch(() => false);
      if (queued) waInfo = ', WA aktivasi diantrekan.';
    }
    return json({ success:true, message:`Pelanggan ditambahkan (PPPoE: ${pppoe})${microMsg}${waInfo}`, id:saved.lastInsertId, customer_id:saved.lastInsertId });
  } catch (e: any) {
    // Index unik pppoe_username (pagar konkuren di samping cek di atas).
    if (/unique|duplicate/i.test(String(e?.message || e))) {
      return fail('Username PPPoE sudah dipakai pelanggan lain.', 400);
    }
    console.error('customers POST error', e);
    return fail('Gagal simpan pelanggan.', 500);
  }
}
