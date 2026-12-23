import { NextRequest } from 'next/server';
import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { queryAll, queryExec, queryOne, getSetting } from '@/lib/server/db';
import { fail, hasCapability, json, ok, requireUser } from '@/lib/server/auth';
import { routerOS, rosTrap } from '@/lib/server/routeros';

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
  await sharp(buf, { animated: false }).metadata();
  const name = `customer-${Date.now()}-${cryptoRandom()}.${ext}`;
  const dir = path.resolve(process.env.GOBILL_DATA_DIR || path.join(process.cwd(), 'data'), 'uploads');
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, name), buf, { mode: 0o644 });
  return `/assets/img/${name}`;
}
function cryptoRandom() { return Math.random().toString(36).slice(2, 12); }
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
async function createPppSecret(routerId: number, username: string, password: string, profile: string, comment: string) {
  const row = await queryOne('SELECT * FROM routers WHERE id=?', [routerId]);
  if (!row) return ' (secret PPPoE belum dibuat: router tidak ditemukan)';
  const client = routerOS(row, 5000);
  if (!await client.connect()) return ` (secret PPPoE belum dibuat: gagal konek ke ${row.ip_address})`;
  try {
    const existing = await client.comm('/ppp/secret/print', { '?name': username }, ['?name']);
    const trap = rosTrap(existing);
    if (trap) return ` (secret PPPoE gagal dicek: ${trap})`;
    if (existing.some(r => r.name === username)) return ' (secret PPPoE sudah ada di MikroTik)';
    const result = await client.comm('/ppp/secret/add', { name:username, service:'pppoe', profile:profile || 'default', password:password || username, comment }, ['name','service','profile','password','comment']);
    const error = rosTrap(result);
    return error ? ` (secret PPPoE gagal dibuat: ${error})` : ' (secret PPPoE dibuat di MikroTik)';
  } catch (e: any) { return ` (secret PPPoE gagal dibuat: ${e?.message || e})`; }
  finally { client.disconnect(); }
}
async function setPppSecret(routerId: number, username: string, disabled: boolean) {
  if (!routerId || !username) return '';
  const row = await queryOne('SELECT * FROM routers WHERE id=?', [routerId]);
  if (!row) return '';
  const client = routerOS(row, 5000);
  if (!await client.connect()) return ` (gagal update PPPoE di MikroTik ${row.ip_address})`;
  try {
    const secrets = await client.comm('/ppp/secret/print', { '?name': username }, ['?name']);
    const secret = secrets.find(s => s.name === username);
    if (!secret?.['.id']) return ' (secret PPPoE tidak ditemukan di MikroTik)';
    const result = await client.talk(['/ppp/secret/set', `=.id=${secret['.id']}`, `=disabled=${disabled ? 'yes' : 'no'}`]);
    const error = rosTrap(result);
    return error ? ` (gagal update secret PPPoE: ${error})` : (disabled ? ' Secret PPPoE didisable di MikroTik.' : ' Secret PPPoE diaktifkan lagi di MikroTik.');
  } catch (e: any) { return ` (gagal update secret PPPoE: ${e?.message || e})`; }
  finally { client.disconnect(); }
}

export async function GET(req: NextRequest) {
  const u = await requireUser(req);
  if (u instanceof Response) return u;
  if (!hasCapability(u, 'customers.view')) return fail('Akses ditolak.', 403);
  const url = new URL(req.url);
  const status = url.searchParams.get('status') || '';
  const koneksi = url.searchParams.get('koneksi') || '';
  const kata = (url.searchParams.get('q') || '').trim();
  const where: string[] = [];
  const params: any[] = [];
  if (status === 'aktif' || status === 'isolir') { where.push('c.status = ?'); params.push(status); }
  if (koneksi === 'online' || koneksi === 'offline') { where.push('c.status_koneksi = ?'); params.push(koneksi); }
  if (kata) {
    const like = '%' + kata.replace(/[\\%_]/g, '\\$&') + '%';
    where.push("(c.nama_pelanggan ILIKE ? ESCAPE '\\' OR c.pppoe_username ILIKE ? ESCAPE '\\' OR c.whatsapp ILIKE ? ESCAPE '\\' OR c.alamat ILIKE ? ESCAPE '\\')");
    params.push(like, like, like, like);
  }
  const whereSql = where.length ? ' WHERE ' + where.join(' AND ') : '';
  const perPage = 25;
  let page = Math.max(1, Number(url.searchParams.get('page') || 1));
  const count = await queryOne('SELECT COUNT(*) as c FROM customers c' + whereSql, params);
  const total = Number(count?.c || 0);
  const totalPages = Math.max(1, Math.ceil(total / perPage));
  page = Math.min(page, totalPages);
  const rows = await queryAll("SELECT c.*, p.nama_paket as package_name, p.harga as package_price, r.lokasi_site as router_name FROM customers c LEFT JOIN packages p ON p.id=c.package_id LEFT JOIN routers r ON r.id=c.router_id" + whereSql + ' ORDER BY c.id DESC LIMIT ? OFFSET ?', [...params, perPage, (page - 1) * perPage]);
  const routers = await queryAll('SELECT id,lokasi_site,ip_address,status FROM routers ORDER BY lokasi_site ASC,id DESC');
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
  const passwordPppoe = String(m.password_pppoe || '');
  if (!name || !packageId) return fail('Nama dan paket wajib diisi.', 400);
  try {
    if (pppoe) {
      const existing = await queryOne('SELECT id FROM customers WHERE pppoe_username=?' + (id ? ' AND id<>?' : ''), id ? [pppoe,id] : [pppoe]);
      if (existing) return fail('Username PPPoE sudah dipakai pelanggan lain.', 400);
    } else if (!id) pppoe = Date.now().toString();
    const owner = await waOwner(phone, id);
    if (owner) return fail(`Nomor WhatsApp sudah terdaftar atas nama ${owner}.`, 400);

    let photoUrl = '';
    try { photoUrl = await savePhoto(payload.photo); }
    catch (e: any) { return fail(e?.message || 'Gagal simpan foto.', 400); }

    if (id) {
      const old = await queryOne('SELECT router_id,pppoe_username FROM customers WHERE id=?', [id]);
      if (!old) return fail('Pelanggan tidak ditemukan.', 404);
      if (photoUrl) {
        await queryExec('UPDATE customers SET nama_pelanggan=?,alamat=?,whatsapp=?,router_id=?,package_id=?,status=?,pppoe_username=?,foto_rumah=? WHERE id=?', [name,address,phone,routerId || null,packageId,status,pppoe,photoUrl,id]);
      } else {
        await queryExec('UPDATE customers SET nama_pelanggan=?,alamat=?,whatsapp=?,router_id=?,package_id=?,status=?,pppoe_username=? WHERE id=?', [name,address,phone,routerId || null,packageId,status,pppoe,id]);
      }
      const rid = routerId || Number(old.router_id || 0);
      const login = pppoe || String(old.pppoe_username || '');
      const microMsg = status === 'isolir' ? await setPppSecret(rid, login, true) : await setPppSecret(rid, login, false);
      return ok('Pelanggan berhasil diubah.' + microMsg);
    }

    const pkg = await queryOne('SELECT profile_mikrotik FROM packages WHERE id=?', [packageId]);
    const saved = await queryExec("INSERT INTO customers (nama_pelanggan,alamat,whatsapp,pppoe_username,router_id,package_id,status,status_koneksi,foto_rumah) VALUES (?,?,?,?,?,?,'aktif','offline',?)", [name,address,phone,pppoe,routerId || null,packageId,photoUrl || null]);
    let microMsg = '';
    if (routerId) microMsg = await createPppSecret(routerId, pppoe, passwordPppoe, String(pkg?.profile_mikrotik || 'default'), name);
    let waInfo = '';
    if ((await getSetting('wa_enabled','0')) === '1' && normalizePhone(phone)) {
      const template = await getSetting('wa_tpl_aktivasi', 'Halo {{nama}}, layanan Anda sudah terdaftar. ID PPPoE: {{ppp}}');
      const message = template.replaceAll('{{nama}}', name).replaceAll('{{ppp}}', pppoe);
      await queryExec("INSERT INTO wa_queue (customer_id,tipe,target,pesan,status) VALUES (?,?,?,?, 'pending')", [saved.lastInsertId,'aktivasi',normalizePhone(phone),message]);
      waInfo = ', WA aktivasi diantrekan.';
    }
    return json({ success:true, message:`Pelanggan ditambahkan (PPPoE: ${pppoe})${microMsg}${waInfo}`, id:saved.lastInsertId, customer_id:saved.lastInsertId });
  } catch (e: any) {
    console.error('customers POST error', e);
    return fail('Gagal simpan pelanggan: ' + (e?.message || e), 500);
  }
}
