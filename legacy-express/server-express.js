import express from 'express';
import session from 'express-session';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { initDb, db, q, q1, run, getSetting, saveSetting } from './db.js';
import { rupiah, waNormalizePhone, waRender, waDefaultTpl, nowLocal, todayLocal, monthLocal } from './helpers.js';
import { testMikrotik, RouterOSClient } from './routeros.js';
import { startBaileys, stopBaileys, logoutBaileys, getBaileysStatus, getBaileysQr, sendBaileysMessage } from './wa_baileys.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = process.env.PORT || 3000;

initDb();

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, '..', 'views'));
app.use(express.urlencoded({ extended: true }));
app.use(express.json({ limit: '3mb' }));
app.use('/assets', express.static(path.join(__dirname, '..', 'assets')));

app.use(session({
  secret: process.env.SESSION_SECRET || 'gobill-forest-emerald-secret',
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: 'strict', secure: process.env.NODE_ENV === 'production' }
}));
if (!process.env.SESSION_SECRET) console.warn('[!] SESSION_SECRET tidak diset. Gunakan env SESSION_SECRET dengan nilai acak untuk keamanan.');

// CSRF protection via Origin/Referer check
app.use((req, res, next) => {
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
    const origin = req.headers['origin'] || '';
    const referer = req.headers['referer'] || '';
    const host = req.headers['host'] || '';
    if (origin && !origin.includes(host)) {
      return res.status(403).json({ success: false, message: 'Permintaan ditolak (CSRF).' });
    }
    if (referer && !referer.includes(host)) {
      return res.status(403).json({ success: false, message: 'Permintaan ditolak (CSRF).' });
    }
  }
  next();
});

// Router password encryption helpers
const ENCRYPTION_KEY = crypto.createHash('sha256').update(process.env.SESSION_SECRET || 'gobill-forest-emerald-secret').digest();
function encryptPassword(pt) {
  if (!pt) return '';
  const iv = crypto.randomBytes(16);
  const c = crypto.createCipheriv('aes-256-gcm', ENCRYPTION_KEY, iv);
  let enc = c.update(pt, 'utf8', 'hex'); enc += c.final('hex');
  return iv.toString('hex') + ':' + c.getAuthTag().toString('hex') + ':' + enc;
}
function decryptRouter(router) {
  if (!router) return router;
  const pw = String(router.api_password || '');
  const parts = pw.split(':');
  if (parts.length === 3) {
    try {
      const iv = Buffer.from(parts[0], 'hex');
      const tag = Buffer.from(parts[1], 'hex');
      const d = crypto.createDecipheriv('aes-256-gcm', ENCRYPTION_KEY, iv);
      d.setAuthTag(tag);
      let dec = d.update(parts[2], 'hex', 'utf8'); dec += d.final('utf8');
      return { ...router, api_password: dec };
    } catch { return router; }
  }
  return router;
}

// Flash helper
app.use((req, res, next) => {
  res.locals.flash = req.session.flash || null;
  delete req.session.flash;
  res.locals.currentUser = req.session.user || null;
  res.locals.currentRole = req.session.user?.role || null;
  res.locals.isSuperAdmin = req.session.user?.role === 'super_admin';
  res.locals.isTeknisi = req.session.user?.role === 'teknisi';
  res.locals.rupiah = rupiah;
  res.locals.path = req.path;
  res.locals.query = req.query;
  res.locals.waDefaultTpl = waDefaultTpl;
  res.locals.getSetting = getSetting;
  res.locals.appName = ((getSetting('app_name', '') || '').trim()) || 'GoBill';
  res.locals.appLogo = getSetting('app_logo', '') || '';
  next();
});

function requireLogin(req, res, next) {
  if (!req.session.user) return res.redirect('/login');
  next();
}
function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.session.user) return res.redirect('/login');
    if (!roles.includes(req.session.user.role)) {
      return res.status(403).send('Akses ditolak: role tidak diizinkan.');
    }
    next();
  };
}
function apiRole(...roles) {
  return (req, res, next) => {
    if (!req.session.user) return res.status(401).json({ success: false, message: 'Session habis. Silakan login ulang.' });
    if (!roles.includes(req.session.user.role)) return res.status(403).json({ success: false, message: 'Akses ditolak.' });
    next();
  };
}

function flash(req, type, message) {
  req.session.flash = { type, message };
}

// Rate limiter untuk login
const loginAttempts = new Map();
setInterval(() => { loginAttempts.clear(); }, 15 * 60 * 1000);

// ---------- AUTH ----------
app.get('/login', (req, res) => {
  if (req.session.user) return res.redirect('/');
  res.render('login', { error: null });
});

app.post('/login', (req, res) => {
  const ip = req.ip || req.connection?.remoteAddress || 'unknown';
  const attempts = loginAttempts.get(ip) || 0;
  if (attempts >= 5) {
    return res.status(429).render('login', { error: 'Terlalu banyak percobaan login. Coba lagi 15 menit.' });
  }
  const { username, password } = req.body;
  const u = q1('SELECT * FROM users WHERE username = ?', (username || '').trim());
  if (u && bcrypt.compareSync(password || '', u.password)) {
    req.session.user = { id: u.id, username: u.username, name: u.name, role: u.role };
    loginAttempts.delete(ip);
    return res.redirect('/');
  }
  loginAttempts.set(ip, attempts + 1);
  res.status(401).render('login', { error: 'Username / password salah.' });
});

app.get('/logout', (req, res) => {
  req.session.destroy(() => res.redirect('/login'));
});

// ---------- PROFILE ----------
app.get('/profile', requireLogin, (req, res) => {
  res.render('profile');
});

app.post('/profile/appname', apiRole('super_admin'), (req, res) => {
  const name = String(req.body.app_name || '').trim().slice(0, 40);
  if (!name) return res.json({ success: false, message: 'Nama aplikasi wajib diisi.' });
  saveSetting('app_name', name);
  if (req.body.remove_logo) {
    const old = getSetting('app_logo', '') || '';
    if (old) { try { fs.unlinkSync(path.join(__dirname, '..', old.replace(/^\//, ''))); } catch {} }
    saveSetting('app_logo', '');
    return res.json({ success: true, message: 'Logo dihapus dan nama aplikasi diperbarui.' });
  }
  if (req.body.logoData) {
    const m = String(req.body.logoData).match(/^data:image\/(png|jpeg|gif|webp|svg\+xml);base64,(.+)$/);
    if (!m) return res.json({ success: false, message: 'Format logo tidak valid (PNG/JPG/GIF/WebP/SVG).' });
    const buf = Buffer.from(m[2], 'base64');
    if (!buf.length || buf.length > 2 * 1024 * 1024) return res.json({ success: false, message: 'Ukuran logo maks 2 MB.' });
    const ext = m[1] === 'jpeg' ? '.jpg' : (m[1] === 'svg+xml' ? '.svg' : '.' + m[1]);
    const rel = '/assets/img/app-logo' + ext;
    const old = getSetting('app_logo', '') || '';
    if (old && old !== rel) { try { fs.unlinkSync(path.join(__dirname, '..', old.replace(/^\//, ''))); } catch {} }
    fs.mkdirSync(path.join(__dirname, '..', 'assets', 'img'), { recursive: true });
    fs.writeFileSync(path.join(__dirname, '..', 'assets', 'img', 'app-logo' + ext), buf);
    saveSetting('app_logo', rel);
  }
  return res.json({ success: true, message: 'Nama aplikasi & logo diperbarui.' });
});

app.post('/profile/password', requireLogin, (req, res) => {
  const { old_password, new_password, confirm_password } = req.body;
  const user = q1('SELECT * FROM users WHERE id = ?', req.session.user.id);
  if (!user) { req.session.destroy(() => res.redirect('/login')); return; }
  if (!old_password || !bcrypt.compareSync(String(old_password), user.password)) {
    flash(req, 'error', 'Password lama tidak sesuai.');
    return res.redirect('/profile');
  }
  const np = String(new_password || '');
  if (np.length < 6) { flash(req, 'error', 'Password baru minimal 6 karakter.'); return res.redirect('/profile');
  }
  if (np !== String(confirm_password || '')) { flash(req, 'error', 'Konfirmasi password baru tidak cocok.'); return res.redirect('/profile'); }
  const hash = bcrypt.hashSync(np, 10);
  run('UPDATE users SET password=? WHERE id=?', hash, user.id);
  flash(req, 'success', 'Password berhasil diperbarui.');
  res.redirect('/profile');
});

// ---------- USERS (ADMIN) ----------
app.get('/users', requireRole('super_admin'), (req, res) => {
  const users = q('SELECT id, username, name, role FROM users ORDER BY id ASC');
  res.render('users', { users });
});

app.post('/users', requireRole('super_admin'), (req, res) => {
  const username = String(req.body.username || '').trim();
  const name = String(req.body.name || '').trim();
  const role = String(req.body.role || '').trim();
  const password = String(req.body.password || '');
  const allowedRoles = ['super_admin', 'teknisi'];

  if (!username || !name || !password) { flash(req, 'error', 'Nama, username, dan password wajib diisi.'); return res.redirect('/users'); }
  if (username.length < 3) { flash(req, 'error', 'Username minimal 3 karakter.'); return res.redirect('/users'); }
  if (password.length < 6) { flash(req, 'error', 'Password minimal 6 karakter.'); return res.redirect('/users'); }
  if (!allowedRoles.includes(role)) { flash(req, 'error', 'Role tidak valid.'); return res.redirect('/users'); }

  const exists = q1('SELECT id FROM users WHERE username = ?', username);
  if (exists) { flash(req, 'error', 'Username sudah digunakan.'); return res.redirect('/users'); }

  const hash = bcrypt.hashSync(password, 10);
  run('INSERT INTO users (username, password, name, role) VALUES (?,?,?,?)', username, hash, name, role);
  flash(req, 'success', `User ${username} (${role.replace('_',' ')}) berhasil ditambahkan.`);
  res.redirect('/users');
});

app.post('/users/delete/:id', requireRole('super_admin'), (req, res) => {
  const id = Number(req.params.id);
  if (id === req.session.user.id) { flash(req, 'error', 'Tidak bisa menghapus akun yang sedang login.'); return res.redirect('/users'); }
  const target = q1('SELECT id, username FROM users WHERE id=?', id);
  if (!target) { flash(req, 'error', 'User tidak ditemukan.'); return res.redirect('/users'); }
  run('DELETE FROM users WHERE id=?', id);
  flash(req, 'success', `User ${target.username} dihapus.`);
  res.redirect('/users');
});

// ---------- DASHBOARD ----------
app.get('/', requireLogin, (req, res) => {
  const pelangganAktif = q1("SELECT COUNT(*) as c FROM customers WHERE status='aktif'").c;
  const pelangganIsolir = q1("SELECT COUNT(*) as c FROM customers WHERE status='isolir'").c;
  const pelangganOnline = q1("SELECT COUNT(*) as c FROM customers WHERE status_koneksi='online'").c;
  const pelangganOffline = q1("SELECT COUNT(*) as c FROM customers WHERE status_koneksi='offline' AND status='aktif'").c;
  const totalTagihan = q1("SELECT COUNT(*) as c FROM invoices WHERE status NOT IN ('paid','lunas')").c;
  const totalLunasHariIni = q1("SELECT COALESCE(SUM(nominal_bayar),0) as s FROM payments WHERE date(tanggal_bayar)=date('now','localtime')").s;
  const recentInvoices = q(`SELECT i.*, c.nama_pelanggan as cname FROM invoices i JOIN customers c ON c.id=i.customer_id ORDER BY i.id DESC LIMIT 8`);
  res.render('dashboard', { pelangganAktif, pelangganIsolir, pelangganOnline, pelangganOffline, totalTagihan, totalLunasHariIni, recentInvoices });
});

// ---------- CUSTOMERS ----------
app.get('/customers/register', requireLogin, (req, res) => {
  if (!['super_admin','teknisi'].includes(req.session.user.role)) {
    return res.status(403).render('error', { message: 'Akses ditolak: halaman ini hanya untuk Super Admin & Teknisi.' });
  }
  const packages = q('SELECT * FROM packages ORDER BY nama_paket ASC');
  const routers = q('SELECT * FROM routers ORDER BY lokasi_site ASC');
  res.render('customer_register', { packages, routers });
});

app.get('/customers', requireLogin, (req, res) => {
  const { status, koneksi } = req.query;
  const where = [];
  const params = [];
  if (status === 'aktif' || status === 'isolir') { where.push('c.status = ?'); params.push(status); }
  if (koneksi === 'online' || koneksi === 'offline') { where.push('c.status_koneksi = ?'); params.push(koneksi); }
  let sql = `SELECT c.*, p.nama_paket as package_name, r.lokasi_site as router_name
             FROM customers c
             LEFT JOIN packages p ON p.id=c.package_id
             LEFT JOIN routers r ON r.id=c.router_id`;
  if (where.length) sql += ' WHERE ' + where.join(' AND ');
  sql += ' ORDER BY c.id DESC';
  const rows = q(sql, ...params);
  const routers = q('SELECT * FROM routers ORDER BY lokasi_site ASC, id DESC');
  const packages = q('SELECT * FROM packages ORDER BY nama_paket ASC');
  const filterLabel = [status ? `Status: ${status}` : '', koneksi ? `Koneksi: ${koneksi}` : ''].filter(Boolean).join(' • ');
  res.render('customers', { rows, routers, packages, filterLabel });
});

app.post('/customers', requireLogin, (req, res) => {
  const body = req.body;
  if (body.id) {
    // edit - super admin only
    if (req.session.user.role !== 'super_admin') return res.status(403).send('Akses ditolak');
    run(`UPDATE customers SET nama_pelanggan=?, alamat=?, whatsapp=?, router_id=?, package_id=?, status=? WHERE id=?`,
      (body.name || '').trim(),
      body.address || '',
      body.phone || '',
      body.router_id ? Number(body.router_id) : null,
      Number(body.package_id),
      (body.status === 'isolir' ? 'isolir' : 'aktif'),
      Number(body.id)
    );
    flash(req, 'success', 'Pelanggan berhasil diubah');
    return res.redirect('/customers');
  }

  // add
  const nama = (body.name || '').trim();
  let pppoe = (body.username_pppoe || '').trim();
  const routerId = body.router_id ? Number(body.router_id) : null;
  const packageId = Number(body.package_id);
  if (!nama || !packageId) { flash(req, 'error', 'Nama dan paket wajib diisi.'); return res.redirect('/customers'); }

  if (!pppoe) {
    // generate auto username
    const base = nowLocal().replace(/[-: ]/g, '');
    pppoe = base;
    let n = 1;
    while (q1('SELECT id FROM customers WHERE pppoe_username=?', pppoe)) { n++; pppoe = base + n; if (n>1000) break; }
  }

  const info = run(`INSERT INTO customers (nama_pelanggan, alamat, whatsapp, pppoe_username, router_id, package_id, status, status_koneksi)
             VALUES (?,?,?,?,?,?, 'aktif', 'offline')`,
    nama, body.address || '', body.phone || '', pppoe, routerId, packageId);

  // enqueue activation WA
  const waTarget = waNormalizePhone(body.phone || '');
  let waInfo = '';
  if (waTarget && String(getSetting('wa_enabled', '0')) === '1') {
    const tpl = getSetting('wa_tpl_aktivasi', '') || waDefaultTpl('wa_tpl_aktivasi');
    const pesan = waRender(tpl, { nama, ppp: pppoe });
    run(`INSERT INTO wa_queue (customer_id, tipe, target, pesan, status) VALUES (?,?,?,?, 'pending')`,
      info.lastInsertRowid, 'aktivasi', waTarget, pesan);
    waInfo = ', WA aktivasi diantrekan';
  }

  flash(req, 'success', `Pelanggan berhasil ditambahkan (PPPoE: ${pppoe})${waInfo}`);
  res.redirect('/customers');
});

app.post('/customers/delete/:id', requireRole('super_admin'), (req, res) => {
  run('DELETE FROM customers WHERE id=?', Number(req.params.id));
  flash(req, 'success', 'Pelanggan berhasil dihapus');
  res.redirect('/customers');
});

// ---------- ROUTERS ----------
app.get('/routers', requireRole('super_admin'), (req, res) => {
  const rows = q('SELECT * FROM routers ORDER BY id DESC');
  res.render('routers', { rows });
});

app.post('/routers', requireRole('super_admin'), (req, res) => {
  const b = req.body;
  const remotePort = Math.min(65535, Math.max(1, Number(b.remote_port) || 22));
  if (b.id) {
    if ((b.password || '').trim() !== '') {
      run(`UPDATE routers SET lokasi_site=?, ip_address=?, api_username=?, api_password=?, api_port=?, remote_port=? WHERE id=?`,
        b.name, b.ip, b.username, encryptPassword(b.password), Number(b.port || 8728), remotePort, Number(b.id));
    } else {
      run(`UPDATE routers SET lokasi_site=?, ip_address=?, api_username=?, api_port=?, remote_port=? WHERE id=?`,
        b.name, b.ip, b.username, Number(b.port || 8728), remotePort, Number(b.id));
    }
    flash(req, 'success', 'Router berhasil diubah');
  } else {
    run(`INSERT INTO routers (lokasi_site, ip_address, api_username, api_password, api_port, remote_port, status) VALUES (?,?,?,?,?,?, 'unknown')`,
      b.name, b.ip, b.username, encryptPassword(b.password || ''), Number(b.port || 8728), remotePort);
    flash(req, 'success', 'Router berhasil ditambahkan');
  }
  res.redirect('/routers');
});

app.post('/routers/delete/:id', requireRole('super_admin'), (req, res) => {
  run('DELETE FROM routers WHERE id=?', Number(req.params.id));
  flash(req, 'success', 'Router berhasil dihapus');
  res.redirect('/routers');
});

app.post('/api/mikrotik_test', apiRole('super_admin'), async (req, res) => {
  const routerId = Number(req.body.router_id || 0);
  const router = decryptRouter(q1('SELECT * FROM routers WHERE id=?', routerId));
  if (!router) return res.status(404).json({ success: false, message: 'Router tidak ditemukan' });
  try {
    const ok = await testMikrotik(router);
    run("UPDATE routers SET status=?, last_check=datetime('now','localtime') WHERE id=?", ok ? 'online' : 'offline', routerId);
    return res.json({ success: ok, message: ok ? `Konek ke ${router.ip_address} OK` : `Gagal konek ke ${router.ip_address}` });
  } catch (e) {
    run("UPDATE routers SET status='offline', last_check=datetime('now','localtime') WHERE id=?", routerId);
    return res.json({ success: false, message: 'Error: ' + (e.message || String(e)) });
  }
});

// ---------- PACKAGES ----------
async function getMikrotikPppProfiles() {
  const routers = q('SELECT * FROM routers ORDER BY id DESC');
  const profiles = new Set();
  const sources = [];
  let lastError = null;
  for (const raw of routers) {
    const router = decryptRouter(raw);
    const api = new RouterOSClient({
      host: router.ip_address,
      port: router.api_port || 8728,
      user: router.api_username,
      password: router.api_password,
      timeout: 5000,
    });
    let ok = false;
    try { ok = await api.connect(); } catch (e) { lastError = e.message || String(e); }
    if (!ok) { api.disconnect(); continue; }
    try {
      const res = await api.comm('/ppp/profile/print');
      let added = 0;
      for (const row of res) {
        if (row && row.name && !row['!trap'] && !row['!fatal']) { profiles.add(String(row.name)); added++; }
      }
      if (added > 0) sources.push(router.lokasi_site || router.ip_address);
    } catch (e) {
      lastError = e.message || String(e);
    }
    api.disconnect();
  }
  if (profiles.size === 0 && routers.length === 0) lastError = 'Belum ada router yang dikonfigurasi.';
  return { profiles: Array.from(profiles).sort((a,b)=>a.localeCompare(b)), source: sources.join(', '), error: lastError, routerCount: routers.length };
}

app.get('/packages', requireRole('super_admin'), async (req, res) => {
  const rows = q('SELECT * FROM packages ORDER BY harga ASC');
  const mt = await getMikrotikPppProfiles();
  res.render('packages', { rows, mtProfiles: mt.profiles, mtSource: mt.source, mtError: mt.error });
});

app.post('/packages', requireRole('super_admin'), (req, res) => {
  const b = req.body;
  if (b.id) {
    run('UPDATE packages SET nama_paket=?, harga=?, profile_mikrotik=? WHERE id=?',
      b.name, Number(b.price || 0), b.mikrotik_profile || 'default', Number(b.id));
    flash(req, 'success', 'Paket berhasil diubah');
  } else {
    run('INSERT INTO packages (nama_paket, harga, profile_mikrotik) VALUES (?,?,?)',
      b.name, Number(b.price || 0), b.mikrotik_profile || 'default');
    flash(req, 'success', 'Paket berhasil ditambahkan');
  }
  res.redirect('/packages');
});

app.post('/packages/delete/:id', requireRole('super_admin'), (req, res) => {
  run('DELETE FROM packages WHERE id=?', Number(req.params.id));
  flash(req, 'success', 'Paket berhasil dihapus');
  res.redirect('/packages');
});

// ---------- INVOICES ----------
app.get('/invoices', requireLogin, (req, res) => {
  const filter = ['berjalan','lunas','nunggak'].includes(req.query.filter) ? req.query.filter : '';
  let where = '';
  if (filter === 'berjalan') where = "WHERE i.status NOT IN ('paid','lunas') AND date(i.batas_bayar) >= date('now','localtime')";
  else if (filter === 'lunas') where = "WHERE i.status IN ('paid','lunas')";
  else if (filter === 'nunggak') where = "WHERE i.status NOT IN ('paid','lunas') AND date(i.batas_bayar) < date('now','localtime')";

  const rows = q(`SELECT i.*, c.nama_pelanggan AS cname, py.tanggal_bayar, u.name AS admin_name
    FROM invoices i
    JOIN customers c ON c.id=i.customer_id
    LEFT JOIN payments py ON py.invoice_id=i.id
    LEFT JOIN users u ON u.id=py.diproses_oleh
    ${where}
    ORDER BY i.batas_bayar DESC, i.id DESC`);

  let totalHariIni = null;
  if (filter === 'lunas') {
    totalHariIni = q1("SELECT COALESCE(SUM(nominal_bayar),0) as s FROM payments WHERE date(tanggal_bayar)=date('now','localtime')").s;
  }
  const filterLabel = { berjalan: 'Tagihan Berjalan', lunas: 'Tagihan Lunas', nunggak: 'Tagihan Nunggak' }[filter] || '';
  res.render('invoices', { rows, filter, filterLabel, totalHariIni });
});

app.post('/api/pay_invoice', apiRole('super_admin'), async (req, res) => {
  const id = Number(req.body.invoice_id || 0);
  if (!id) return res.status(400).json({ success: false, message: 'invoice_id tidak valid' });
  const inv = q1(`SELECT i.*, c.pppoe_username, c.router_id, c.nama_pelanggan, c.whatsapp, c.id as customer_id, p.profile_mikrotik
    FROM invoices i
    JOIN customers c ON c.id=i.customer_id
    LEFT JOIN packages p ON p.id=c.package_id
    WHERE i.id=?`, id);
  if (!inv) return res.status(404).json({ success: false, message: 'Tagihan tidak ditemukan' });
  if (['paid','lunas'].includes(inv.status)) return res.json({ success: false, message: 'Tagihan sudah lunas' });

  try {
    db.exec('BEGIN');
    run("UPDATE invoices SET status='paid', tanggal_lunas=datetime('now','localtime') WHERE id=?", id);
    run(`INSERT INTO payments (invoice_id, nominal_bayar, tanggal_bayar, diproses_oleh, keterangan)
         VALUES (?,?,datetime('now','localtime'),?,?)`, id, inv.total_tagihan, req.session.user.id, 'Pelunasan via admin');
    run("UPDATE customers SET status='aktif' WHERE id=?", inv.customer_id);
    db.exec('COMMIT');
  } catch (e) {
    try { db.exec('ROLLBACK'); } catch {}
    return res.status(500).json({ success: false, message: 'Gagal update DB: ' + e.message });
  }

  let mikrotikMsg = 'DB updated, skip MikroTik (router tidak diset).';
  if (inv.router_id) {
    const router = q1('SELECT * FROM routers WHERE id=?', inv.router_id);
    if (router) {
      const api = new RouterOSClient({
        host: router.ip_address, port: router.api_port || 8728,
        user: router.api_username, password: router.api_password, timeout: 5000
      });
      const ok = await api.connect();
      if (ok) {
        try {
          const profile = inv.profile_mikrotik || 'default';
          await api.comm('/ppp/secret/set', { numbers: inv.pppoe_username, profile, disabled: 'no' });
          mikrotikMsg = `Pelanggan ${inv.pppoe_username} diaktifkan (profile: ${profile}).`;
        } catch (e) {
          mikrotikMsg = 'Gagal perintah ke MikroTik (' + e.message + '). Aktifkan manual.';
        }
        api.disconnect();
      } else {
        mikrotikMsg = 'Gagal konek ke MikroTik, tapi DB sudah lunas. Aktifkan manual.';
      }
    }
  }

  // WA kwitansi (text only in node version for simplicity)
  let waMsg = '';
  try {
    const target = waNormalizePhone(inv.whatsapp || '');
    if (target && String(getSetting('wa_enabled','0')) === '1') {
      const tpl = getSetting('wa_tpl_kwitansi', '') || waDefaultTpl('wa_tpl_kwitansi');
      const msg = waRender(tpl, {
        nama: inv.nama_pelanggan,
        periode: inv.periode_bulan || '-',
        nominal: rupiah(inv.total_tagihan),
        nomor: inv.nomor_tagihan,
        tanggal_lunas: nowLocal(),
        admin: req.session.user.name || req.session.user.username,
      });
      const r = await waSend(target, msg, inv.customer_id, 'kwitansi');
      waMsg = r.ok ? ' Kwitansi WA terkirim.' : (r.skipped ? '' : ` (WA gagal: ${r.message})`);
    }
  } catch (e) {
    // ignore WA errors
  }

  return res.json({ success: true, message: 'Tagihan dilunasi. ' + mikrotikMsg + waMsg });
});

// ---------- WA HELPERS ----------
function waGatewayMode() {
  const mode = String(getSetting('wa_gateway_mode', 'baileys') || 'baileys').toLowerCase();
  return mode === 'gowa' ? 'gowa' : 'baileys';
}
function waGowaBase() {
  return String(getSetting('wa_api_url', '') || '').trim().replace(/\/+$/, '');
}
function waAuthHeader() {
  const token = String(getSetting('wa_api_token', '') || '').trim();
  if (!token) return null;
  if (token.toLowerCase().startsWith('basic ')) return token;
  if (token.includes(':')) return 'Basic ' + Buffer.from(token).toString('base64');
  return 'Basic ' + token;
}
function waHeaders(isMultipart = false) {
  const h = {};
  if (!isMultipart) h['Content-Type'] = 'application/json';
  const auth = waAuthHeader();
  if (auth) h['Authorization'] = auth;
  const dev = String(getSetting('wa_device_id', '') || '').trim();
  if (dev) h['X-Device-Id'] = dev;
  return h;
}

async function waSend(target, message, customerId = null, tipe = 'tagihan') {
  const enabled = String(getSetting('wa_enabled', '0')) === '1';
  const mode = waGatewayMode();
  const log = (status, respon) => {
    try {
      run(`INSERT INTO wa_logs (customer_id, tipe, target, pesan, status, respon) VALUES (?,?,?,?,?,?)`,
        customerId, tipe, target, message, status, String(respon).slice(0, 2000));
    } catch {}
  };

  if (!enabled) return { ok: false, skipped: true, message: 'WA gateway nonaktif.' };
  if (!target || !message) { log('gagal', 'target/pesan kosong'); return { ok: false, skipped: false, message: 'Nomor tujuan / pesan kosong.' }; }

  if (mode === 'baileys') {
    try {
      const r = await sendBaileysMessage(target, message);
      if (r.ok) { log('terkirim', r.message || 'OK'); return { ok: true, skipped: false, message: r.message || 'Pesan terkirim.' }; }
      log('gagal', r.message || 'gagal');
      return { ok: false, skipped: false, message: r.message || 'Gagal kirim WA.' };
    } catch (e) {
      log('gagal', e.message || String(e));
      return { ok: false, skipped: false, message: e.message || String(e) };
    }
  }

  const base = waGowaBase();
  if (!base) { log('gagal', 'base URL kosong'); return { ok: false, skipped: true, message: 'Base URL GOWA belum dikonfigurasi.' }; }
  try {
    const resp = await fetch(base + '/send/message', {
      method: 'POST',
      headers: waHeaders(),
      body: JSON.stringify({ phone: target, message })
    });
    const text = await resp.text();
    let j; try { j = JSON.parse(text); } catch { j = null; }
    if (resp.ok && (!j || j.code === undefined || j.code === 200 || j.success === true)) {
      log('terkirim', text);
      return { ok: true, skipped: false, message: 'Pesan terkirim.' };
    }
    const msg = (j && (j.message || j.error)) || text || ('HTTP ' + resp.status);
    log('gagal', msg);
    return { ok: false, skipped: false, message: msg };
  } catch (e) {
    log('gagal', e.message);
    return { ok: false, skipped: false, message: e.message };
  }
}

async function waGowaStatus() {
  const base = waGowaBase();
  if (!base) return { ok: false, message: 'Base URL GOWA belum diisi.', data: {} };
  try {
    const resp = await fetch(base + '/app/status', { headers: waHeaders(true) });
    const text = await resp.text();
    let j; try { j = JSON.parse(text); } catch { j = {}; }
    const resData = (j && j.results) || {};
    const connected = !!(resData.is_connected && resData.is_logged_in);
    return { ok: resp.ok && connected, message: connected ? `GOWA terhubung (${resData.device_id || 'default'}).` : `GOWA: ${j.message || 'tidak terhubung'}`, data: resData };
  } catch (e) {
    return { ok: false, message: 'Gagal konek GOWA: ' + e.message, data: {} };
  }
}

async function waGatewayStatus() {
  if (waGatewayMode() === 'baileys') {
    const st = getBaileysStatus();
    return { ok: !!st.connected, message: st.message || (st.connected ? 'WhatsApp terhubung.' : 'WhatsApp belum terhubung.'), data: st, mode: 'baileys' };
  }
  const st = await waGowaStatus();
  return { ...st, mode: 'gowa' };
}

async function waGowaQrLogin() {
  const base = waGowaBase();
  if (!base) return { ok: false, message: 'Base URL GOWA belum diisi.' };
  try {
    const resp = await fetch(base + '/app/login', { headers: waHeaders() });
    const text = await resp.text();
    let j; try { j = JSON.parse(text); } catch { j = {}; }
    if (!resp.ok) return { ok: false, message: 'GOWA HTTP ' + resp.status + ': ' + (j.message || text.slice(0,200)) };
    const results = j.results || {};
    const qrLink = results.qr_link || results.qrLink;
    if (!qrLink) return { ok: false, message: 'GOWA tidak mengembalikan qr_link.' };
    return { ok: true, data: { device_id: results.device_id || getSetting('wa_device_id',''), qr_link: qrLink, qr_duration: results.qr_duration || 0 } };
  } catch (e) {
    return { ok: false, message: 'Gagal konek GOWA: ' + e.message };
  }
}

app.post('/api/wa_send_invoice', apiRole('super_admin'), async (req, res) => {
  const id = Number(req.body.invoice_id || 0);
  const inv = q1(`SELECT i.*, c.nama_pelanggan, c.whatsapp, c.id as customer_id, py.tanggal_bayar, u.name AS admin_name
    FROM invoices i JOIN customers c ON c.id=i.customer_id
    LEFT JOIN payments py ON py.invoice_id=i.id
    LEFT JOIN users u ON u.id=py.diproses_oleh
    WHERE i.id=?`, id);
  if (!inv) return res.status(404).json({ success: false, message: 'Tagihan tidak ditemukan' });
  const target = waNormalizePhone(inv.whatsapp || '');
  if (!target) return res.json({ success: false, message: 'Nomor WA pelanggan kosong/tidak valid.' });

  const paid = ['paid','lunas'].includes(inv.status);
  const data = {
    nama: inv.nama_pelanggan, periode: inv.periode_bulan || '-', nominal: rupiah(inv.total_tagihan),
    nomor: inv.nomor_tagihan, jatuh_tempo: inv.batas_bayar, tanggal_lunas: inv.tanggal_lunas || inv.tanggal_bayar || '-', admin: inv.admin_name || '-'
  };
  const tipe = paid ? 'kwitansi' : 'tagihan';
  const tpl = getSetting(paid ? 'wa_tpl_kwitansi' : 'wa_tpl_tagihan', '') || waDefaultTpl(paid ? 'wa_tpl_kwitansi' : 'wa_tpl_tagihan');
  const r = await waSend(target, waRender(tpl, data), inv.customer_id, tipe);
  return res.json({ success: r.ok, message: r.ok ? `WA ${tipe} terkirim ke ${target}.` : ('Gagal kirim WA: ' + r.message) });
});

// ---------- INVOICES MASS ----------
app.get('/invoices/mass', requireRole('super_admin'), (req, res) => {
  const periode = /^\d{4}-\d{2}$/.test(req.query.periode || '') ? req.query.periode : monthLocal();
  const tglDefault = Math.min(28, Math.max(1, Number(getSetting('batas_bayar_tgl', '11')) || 11));
  const batas = /^\d{4}-\d{2}-\d{2}$/.test(req.query.batas || '') ? req.query.batas : (periode + '-' + String(tglDefault).padStart(2, '0'));
  const scope = ['aktif','isolir','semua'].includes(req.query.scope) ? req.query.scope : 'aktif';
  const periodesRows = q("SELECT DISTINCT periode_bulan FROM invoices ORDER BY periode_bulan DESC LIMIT 24");
  let opts = periodesRows.map(r => r.periode_bulan);
  if (!opts.includes(monthLocal())) opts.push(monthLocal());
  opts = [...new Set(opts)].sort().reverse();

  const inScope = scope === 'aktif' ? "('aktif')" : scope === 'isolir' ? "('isolir')" : "('aktif','isolir')";
  const belum = q(`SELECT c.id, c.nama_pelanggan, c.whatsapp, c.status as cstatus, p.nama_paket, p.harga
    FROM customers c JOIN packages p ON p.id=c.package_id
    WHERE c.status IN ${inScope}
      AND NOT EXISTS (SELECT 1 FROM invoices i WHERE i.customer_id=c.id AND i.periode_bulan=?)
    ORDER BY c.nama_pelanggan`, periode);
  const belumTotal = belum.reduce((s, r) => s + Number(r.harga || 0), 0);
  const waOn = String(getSetting('wa_enabled','0')) === '1';
  res.render('invoices_mass', { periode, batas, tglDefault, scope, opts, belum, belumTotal, waOn });
});

app.post('/invoices/mass/default-due', requireRole('super_admin'), (req, res) => {
  const tgl = Math.min(28, Math.max(1, Number(req.body.batas_tgl) || 11));
  saveSetting('batas_bayar_tgl', String(tgl));
  flash(req, 'success', `Tanggal jatuh tempo default disimpan: setiap tanggal ${tgl}.`);
  const periode = /^\d{4}-\d{2}$/.test(req.body.periode || '') ? req.body.periode : monthLocal();
  res.redirect('/invoices/mass?periode=' + periode);
});

app.post('/api/inv_mass_generate', apiRole('super_admin'), (req, res) => {
  const periode = String(req.body.periode || '').trim();
  if (!/^\d{4}-\d{2}$/.test(periode)) return res.json({ success:false, message:'Periode tidak valid.' });
  const batas = String(req.body.batas_bayar || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(batas)) return res.json({ success:false, message:'Jatuh tempo tidak valid.' });
  const scope = ['aktif','isolir','semua'].includes(req.body.scope) ? req.body.scope : 'aktif';
  const waOn = String(getSetting('wa_enabled','0')) === '1';
  const waFlag = Number(req.body.wa || 0) === 1 && waOn;
  const inScope = scope === 'aktif' ? "('aktif')" : scope === 'isolir' ? "('isolir')" : "('aktif','isolir')";

  const pendaftar = q(`SELECT c.id, c.nama_pelanggan, c.whatsapp, p.harga
    FROM customers c JOIN packages p ON p.id=c.package_id
    WHERE c.status IN ${inScope}
      AND NOT EXISTS (SELECT 1 FROM invoices i WHERE i.customer_id=c.id AND i.periode_bulan=?)
    ORDER BY c.nama_pelanggan`, periode);

  const tpl = getSetting('wa_tpl_tagihan','') || waDefaultTpl('wa_tpl_tagihan');
  let created = 0, waOk = 0, waNo = 0;
  const cekN = db.prepare('SELECT id FROM invoices WHERE nomor_tagihan=?');
  const ins = db.prepare(`INSERT OR IGNORE INTO invoices (nomor_tagihan, customer_id, periode_bulan, total_tagihan, tanggal_dibuat, batas_bayar, status)
    VALUES (?,?,?,?,date('now','localtime'),?,'unpaid')`);

  for (const c of pendaftar) {
    const base = 'INV-' + periode.replace('-', '') + '-' + c.id;
    let nomor = base, n = 1;
    while (cekN.get(nomor)) { n++; nomor = base + '-' + n; if (n>1000) break; }
    ins.run(nomor, c.id, periode, Number(c.harga||0), batas);
    created++;
    if (waFlag) {
      const target = waNormalizePhone(c.whatsapp || '');
      if (target) {
        const dup = q1(`SELECT 1 as x FROM wa_queue WHERE status='pending' AND tipe='tagihan' AND customer_id=? AND pesan LIKE ? LIMIT 1`, c.id, '%'+nomor+'%');
        if (!dup) {
          run(`INSERT INTO wa_queue (customer_id, tipe, target, pesan, status) VALUES (?,?,?,?, 'pending')`,
            c.id, 'tagihan', target, waRender(tpl, { nama: c.nama_pelanggan, periode, nominal: rupiah(c.harga), nomor, jatuh_tempo: batas }));
          waOk++;
        } else waNo++;
      } else waNo++;
    }
  }
  const waInfo = waFlag ? `, WA diantrekan: ${waOk}${waNo ? ` (lewati ${waNo})` : ''}` : (waOn ? ', WA tidak diantrekan' : ' (WA nonaktif)');
  return res.json({ success:true, message:`Tagihan massal periode ${periode}: ${created} tagihan dibuat${waInfo}.`, created, wa_queued: waOk, wa_skip: waNo });
});

// ---------- WA SETTINGS / TEMPLATES / LOGS / CONNECT ----------
app.get('/wa/settings', requireRole('super_admin'), async (req, res) => {
  const cfg = {
    enabled: String(getSetting('wa_enabled','0')) === '1',
    mode: waGatewayMode(),
    url: getSetting('wa_api_url','http://127.0.0.1:3000'),
    token: getSetting('wa_api_token',''),
    device: getSetting('wa_device_id',''),
    delay: Number(getSetting('wa_delay_detik','15')),
    jitter: Number(getSetting('wa_jitter_detik','10')),
    maxrun: Number(getSetting('wa_max_per_run','20')),
    mulai: getSetting('wa_jam_mulai','07:00'),
    selesai: getSetting('wa_jam_selesai','21:00'),
    public_base: getSetting('wa_public_base',''),
    img: String(getSetting('wa_kwitansi_image','1')) === '1',
  };
  const pendingQ = q1("SELECT COUNT(*) as c FROM wa_queue WHERE status='pending'").c;
  const gateway = await waGatewayStatus();
  res.render('wa_settings', { cfg, pendingQ, gowa: gateway, msg: null });
});

app.post('/wa/settings', requireRole('super_admin'), async (req, res) => {
  if (req.body.aksi === 'test') {
    const to = waNormalizePhone(req.body.test_target || '');
    if (!to) { flash(req,'error','Nomor tes tidak valid.'); return res.redirect('/wa/settings'); }
    const r = await waSend(to, 'Tes gateway WA GoBill: pesan ini menandakan konfigurasi benar. 👍', null, 'tes');
    flash(req, r.ok ? 'success' : 'error', r.message);
    return res.redirect('/wa/settings');
  }
  const mode = (String(req.body.wa_gateway_mode || 'baileys') === 'gowa') ? 'gowa' : 'baileys';
  saveSetting('wa_gateway_mode', mode);
  saveSetting('wa_enabled', req.body.wa_enabled ? '1' : '0');
  saveSetting('wa_api_url', String(req.body.wa_api_url||'').trim().replace(/\/+$/,''));
  saveSetting('wa_api_token', String(req.body.wa_api_token||'').trim());
  saveSetting('wa_device_id', String(req.body.wa_device_id||'').trim());
  saveSetting('wa_delay_detik', Math.max(0, Number(req.body.wa_delay_detik||15)));
  saveSetting('wa_jitter_detik', Math.max(0, Number(req.body.wa_jitter_detik||10)));
  saveSetting('wa_max_per_run', Math.max(1, Number(req.body.wa_max_per_run||20)));
  saveSetting('wa_jam_mulai', String(req.body.wa_jam_mulai||'07:00'));
  saveSetting('wa_jam_selesai', String(req.body.wa_jam_selesai||'21:00'));
  saveSetting('wa_public_base', String(req.body.wa_public_base||'').trim().replace(/\/+$/,''));
  saveSetting('wa_kwitansi_image', req.body.wa_kwitansi_image ? '1' : '0');
  if (mode === 'baileys' && req.body.wa_enabled) {
    startBaileys().catch(() => {});
  }
  flash(req,'success','Pengaturan WA disimpan.');
  res.redirect('/wa/settings');
});

app.get('/wa/templates', requireRole('super_admin'), (req, res) => {
  const cfg = {
    tpl_tagihan: getSetting('wa_tpl_tagihan','') || waDefaultTpl('wa_tpl_tagihan'),
    tpl_kwitansi: getSetting('wa_tpl_kwitansi','') || waDefaultTpl('wa_tpl_kwitansi'),
    tpl_aktivasi: getSetting('wa_tpl_aktivasi','') || waDefaultTpl('wa_tpl_aktivasi'),
    tpl_reminder: getSetting('wa_tpl_reminder','') || waDefaultTpl('wa_tpl_reminder'),
    salam: getSetting('wa_salam_list','') || "Halo\nHai\nAssalamualaikum",
  };
  res.render('wa_templates', { cfg });
});

app.post('/wa/templates', requireRole('super_admin'), (req, res) => {
  saveSetting('wa_tpl_tagihan', String(req.body.wa_tpl_tagihan||'').trim());
  saveSetting('wa_tpl_kwitansi', String(req.body.wa_tpl_kwitansi||'').trim());
  saveSetting('wa_tpl_aktivasi', String(req.body.wa_tpl_aktivasi||'').trim());
  saveSetting('wa_tpl_reminder', String(req.body.wa_tpl_reminder||'').trim());
  saveSetting('wa_salam_list', String(req.body.wa_salam_list||'').trim());
  flash(req,'success','Template pesan disimpan.');
  res.redirect('/wa/templates');
});

app.get('/wa/logs', requireRole('super_admin'), (req, res) => {
  const logs = q(`SELECT l.*, c.nama_pelanggan FROM wa_logs l LEFT JOIN customers c ON c.id=l.customer_id ORDER BY l.id DESC LIMIT 100`);
  res.render('wa_logs', { logs });
});

app.get('/wa/connect', requireRole('super_admin'), async (req, res) => {
  const mode = waGatewayMode();
  const base = waGowaBase();
  const device = String(getSetting('wa_device_id','') || '').trim();
  const gateway = await waGatewayStatus();
  res.render('wa_connect', { mode, base, device, gowa: gateway });
});

app.get('/api/gowa_qr', apiRole('super_admin'), async (req, res) => {
  const mode = waGatewayMode();
  if (mode === 'baileys') {
    const action = String(req.query.action || 'status');
    if (action === 'start') {
      const r = await startBaileys();
      const st = getBaileysStatus();
      const qr = getBaileysQr();
      return res.json({ success: r.ok, mode: 'baileys', message: r.message || st.message, status: st, qr_image_url: qr.dataUrl ? ('/api/gowa_qr?action=image&t=' + Date.now()) : null });
    }
    if (action === 'logout') {
      const r = await logoutBaileys();
      return res.json({ success: true, mode: 'baileys', message: r.message, status: getBaileysStatus() });
    }
    if (action === 'stop') {
      await stopBaileys();
      return res.json({ success: true, mode: 'baileys', message: 'Gateway dihentikan.', status: getBaileysStatus() });
    }
    if (action === 'image') {
      const qr = getBaileysQr();
      if (!qr.dataUrl) return res.status(404).json({ success:false, message:'QR belum tersedia. Klik "Buat QR / Hubungkan".' });
      const b64 = String(qr.dataUrl).split(',')[1] || '';
      const buf = Buffer.from(b64, 'base64');
      res.set('Content-Type', 'image/png');
      res.set('Cache-Control', 'no-store');
      return res.send(buf);
    }
    const st = getBaileysStatus();
    const qr = getBaileysQr();
    return res.json({ success: true, mode: 'baileys', status: st, qr_image_url: qr.dataUrl ? ('/api/gowa_qr?action=image&t=' + Date.now()) : null });
  }

  const action = req.query.action || 'start';
  if (action === 'image') {
    let qr = String(req.query.qr || '').trim();
    if (!qr) return res.status(400).json({ success:false, message:'QR link kosong.' });
    const base = waGowaBase();
    if (!/^https?:\/\//i.test(qr)) qr = base + '/' + qr.replace(/^\/+/, '');
    // scheme fix
    try {
      const baseScheme = new URL(base).protocol;
      const qrUrl = new URL(qr);
      if (baseScheme === 'https:' && qrUrl.protocol === 'http:') qrUrl.protocol = 'https:';
      qr = qrUrl.toString();
    } catch {}
    if (!base || !qr.startsWith(base + '/')) return res.status(400).json({ success:false, message:'QR link bukan dari GOWA.' });
    try {
      const resp = await fetch(qr, { headers: waHeaders(true) });
      const buf = Buffer.from(await resp.arrayBuffer());
      if (!resp.ok) return res.status(502).json({ success:false, message:'Gagal ambil gambar QR (HTTP '+resp.status+')' });
      res.set('Content-Type', resp.headers.get('content-type') || 'image/png');
      res.set('Cache-Control', 'no-store');
      return res.send(buf);
    } catch (e) {
      return res.status(502).json({ success:false, message:'Gagal ambil gambar QR: '+e.message });
    }
  }
  const r = await waGowaQrLogin();
  if (!r.ok) return res.status(502).json({ success:false, message:r.message });
  const d = r.data;
  return res.json({ success:true, mode: 'gowa', device_id: d.device_id || null, qr_link: d.qr_link, qr_duration: d.qr_duration || 0, qr_image_url: '/api/gowa_qr?action=image&qr=' + encodeURIComponent(d.qr_link) });
});

// ---------- REMINDER ----------
app.get('/reminder', requireRole('super_admin'), (req, res) => {
  const hari = Math.max(0, Math.min(60, Number(req.query.hari ?? 0)));
  const periode = /^\d{4}-\d{2}$/.test(req.query.periode || '') ? req.query.periode : '';
  const periodes = q("SELECT DISTINCT periode_bulan FROM invoices ORDER BY periode_bulan DESC LIMIT 24");

  let sql = `SELECT i.id, i.nomor_tagihan, i.total_tagihan, i.batas_bayar, i.periode_bulan,
        c.id AS cid, c.nama_pelanggan AS cname, c.whatsapp,
        (SELECT 1 FROM wa_queue w WHERE w.status='pending' AND w.customer_id=i.customer_id AND w.pesan LIKE '%' || i.nomor_tagihan || '%' LIMIT 1) AS wa_pending
    FROM invoices i JOIN customers c ON c.id = i.customer_id
    WHERE i.status NOT IN ('paid','lunas') AND date(i.batas_bayar) = date('now','localtime', '+' || ? || ' day')`;
  const params = [hari];
  if (periode) { sql += ' AND i.periode_bulan = ?'; params.push(periode); }
  sql += ' ORDER BY c.nama_pelanggan';
  const rows = q(sql, ...params);
  const reminderPending = rows.filter(r => r.wa_pending).length;
  const waOn = String(getSetting('wa_enabled','0')) === '1';
  const waPending = q1("SELECT COUNT(*) as c FROM wa_queue WHERE status='pending'").c;
  const d = new Date(); d.setDate(d.getDate() + hari);
  const hariTanggal = d.toISOString().slice(0,10);
  res.render('reminder', { hari, periode, periodes, rows, reminderPending, waOn, waPending, hariTanggal });
});

app.post('/api/wa_send_reminder', apiRole('super_admin'), async (req, res) => {
  const r = await runReminderJobInternal(Number(req.body.hari ?? 0), String(req.body.periode || ''));
  if (String(getSetting('wa_enabled','0')) !== '1') r.message += ' Catatan: gateway WhatsApp NONAKTIF, pesan baru terkirim setelah WA diaktifkan kembali.';
  return res.json({ success: true, ...r });
});

// ---------- ODP / TOPOLOGY ----------
function parseLatLng(s) {
  const str = String(s || '').trim();
  if (!str) return [null, null];
  const m = str.match(/(-?\d{1,3}(?:\.\d+)?)\s*[, ]\s*(-?\d{1,3}(?:\.\d+)?)/);
  if (m) {
    const lat = parseFloat(m[1]); const lng = parseFloat(m[2]);
    if (lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) return [lat, lng];
  }
  return [null, null];
}

app.get('/topologi', requireLogin, (req, res) => {
  if (!['super_admin','teknisi'].includes(req.session.user.role)) {
    return res.status(403).render('error', { message: 'Akses ditolak: halaman Topologi hanya untuk Super Admin & Teknisi.' });
  }
  const rows = q('SELECT * FROM odp ORDER BY nama_odp ASC');
  res.render('topologi', { rows });
});

app.post('/topologi', requireLogin, (req, res) => {
  if (!['super_admin','teknisi'].includes(req.session.user.role)) return res.status(403).send('Akses ditolak');
  const action = req.body.action || '';
  if (action === 'delete') {
    run('DELETE FROM odp WHERE id=?', Number(req.body.id || 0));
    flash(req,'success','ODP dihapus.');
    return res.redirect('/topologi');
  }
  const nama = String(req.body.nama_odp || '').trim();
  const koordinat = String(req.body.koordinat || '').trim();
  if (!nama) { flash(req,'error','Nama ODP wajib diisi.'); return res.redirect('/topologi'); }
  const [lat, lng] = parseLatLng(koordinat);
  if (action === 'edit') {
    run('UPDATE odp SET nama_odp=?, koordinat=?, latitude=?, longitude=? WHERE id=?', nama, koordinat || null, lat, lng, Number(req.body.id||0));
    flash(req,'success', `ODP '${nama}' diperbarui.`);
  } else {
    run('INSERT INTO odp (nama_odp, koordinat, latitude, longitude) VALUES (?,?,?,?)', nama, koordinat || null, lat, lng);
    flash(req,'success', `ODP '${nama}' ditambahkan.`);
  }
  res.redirect('/topologi');
});

// ---------- PPP SECRET LIST (dropdown username PPPoE di form register) ----------
app.get('/api/ppp_secrets', apiRole('super_admin', 'teknisi'), async (req, res) => {
  const routerId = Number(req.query.router_id || 0);
  const router = decryptRouter(q1('SELECT * FROM routers WHERE id=?', routerId));
  if (!router) return res.json({ success: false, message: 'Router tidak ditemukan.' });
  const api = new RouterOSClient({
    host: router.ip_address, port: router.api_port || 8728,
    user: router.api_username, password: router.api_password, timeout: 8000,
  });
  const ok = await api.connect().catch(() => false);
  if (!ok) { api.disconnect(); return res.json({ success: false, message: 'Gagal konek ke MikroTik ' + router.ip_address }); }
  try {
    const rows = await api.comm('/ppp/secret/print');
    const secrets = rows.filter(r => r && r.name).map(r => ({ name: r.name, service: r.service || '', profile: r.profile || '', remoteAddress: r['remote-address'] || '' }));
    secrets.sort((a, b) => a.name.localeCompare(b.name));
    return res.json({ success: true, secrets });
  } catch (e) {
    return res.json({ success: false, message: 'Gagal ambil /ppp/secret: ' + (e.message || String(e)) });
  } finally {
    api.disconnect();
  }
});

// ---------- REMOTE PELANGGAN (NAT dstnat ke modem pelanggan) ----------
// Membuat rule NAT di MikroTik: <ip-router>:<remote_port-setting> -> <ip-pppoe-pelanggan>:80
// URL remote = ip router : port remote modem (setting di menu Router). Satu remote aktif per router.
const REMOTE_LOCK_TTL = 15 * 60 * 1000;
const remoteLocks = new Map(); // routerId -> { user, pppoe, since }
function remoteLockActive(routerId) {
  const l = remoteLocks.get(Number(routerId));
  if (!l) return null;
  if (Date.now() - l.since > REMOTE_LOCK_TTL) { remoteLocks.delete(Number(routerId)); return null; }
  return l;
}
function formatRemoteSince(ts) { return new Date(ts).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }); }
async function remoteNatForward({ router, username, targetIp }) {
  const tag = 'BILLING-REMOTE-' + username;
  const remotePort = Number(router.remote_port || 80);
  const scheme = remotePort === 443 ? 'https' : (remotePort === 22 ? 'ssh' : 'http');
  const api = new RouterOSClient({
    host: router.ip_address, port: router.api_port || 8728,
    user: router.api_username, password: router.api_password, timeout: 8000,
  });
  const ok = await api.connect();
  if (!ok) { api.disconnect(); throw new Error('Gagal konek ke MikroTik ' + router.ip_address); }
  try {
    // Satu port remote hanya bisa diteruskan ke satu modem: bersihkan rule remote lama di router ini dulu.
    const all = await api.comm('/ip/firewall/nat/print', { '?chain': 'dstnat' });
    for (const r of all) {
      if (r && String(r.comment || '').startsWith('BILLING-REMOTE-') && r['.id']) {
        try { await api.comm('/ip/firewall/nat/remove', { numbers: r['.id'] }); } catch {}
      }
    }
    const resp = await api.comm('/ip/firewall/nat/add', {
      chain: 'dstnat', action: 'dst-nat', protocol: 'tcp',
      'dst-port': String(remotePort), 'to-addresses': targetIp, 'to-ports': '80', comment: tag,
    });
    const bad = resp.find(r => r && (r['!trap'] || r['!fatal']));
    if (bad) throw new Error(bad.message || 'ditolak router');
    return { port: remotePort, url: scheme + '://' + router.ip_address + ':' + remotePort, toPort: '80' };
  } finally {
    api.disconnect();
  }
}
async function cleanupRemoteRulesOnRouter(router) {
  const api = new RouterOSClient({ host: router.ip_address, port: router.api_port || 8728, user: router.api_username, password: router.api_password, timeout: 8000 });
  let ok = false;
  try { ok = await api.connect(); } catch {}
  if (!ok) { api.disconnect(); return null; }
  let removed = 0;
  try {
    const rules = await api.comm('/ip/firewall/nat/print', { '?chain': 'dstnat' });
    for (const r of rules) {
      if (r && String(r.comment || '').startsWith('BILLING-REMOTE-') && r['.id']) {
        try { await api.comm('/ip/firewall/nat/remove', { numbers: r['.id'] }); removed++; } catch {}
      }
    }
  } catch { api.disconnect(); return null; }
  api.disconnect();
  return removed;
}
async function cleanupRemoteRulesInternal() {
  const routers = q('SELECT * FROM routers ORDER BY id ASC');
  let removed = 0, failedRouters = 0;
  for (const raw of routers) {
    const n = await cleanupRemoteRulesOnRouter(decryptRouter(raw));
    if (n === null) failedRouters++; else removed += n;
  }
  return { success: true, message: `Cleanup remote: ${removed} rule dihapus${failedRouters ? `, ${failedRouters} router gagal dijangkau` : ''}.`, removed };
}
app.post('/api/remote_release', apiRole('super_admin', 'teknisi'), async (req, res) => {
  const routerId = Number(req.body.router_id || 0);
  const me = req.session.user.username;
  const lock = remoteLockActive(routerId);
  if (lock && lock.user !== me && req.session.user.role !== 'super_admin') {
    return res.json({ success: false, locked: true, message: `Remote router ini sedang dipakai ${lock.user} sejak ${formatRemoteSince(lock.since)}. Hanya pemilik lock atau super_admin yang bisa melepasnya.` });
  }
  const router = decryptRouter(q1('SELECT * FROM routers WHERE id=?', routerId));
  if (!router) return res.json({ success: false, message: 'Router tidak ditemukan.' });
  const removed = await cleanupRemoteRulesOnRouter(router);
  remoteLocks.delete(routerId);
  return res.json({ success: true, message: removed === null ? 'Lock remote dilepas (router tidak terjangkau untuk membersihkan NAT).' : `Remote selesai. ${removed} rule NAT dihapus, router bebas dipakai.` });
});
app.post('/api/remote_customer', apiRole('super_admin', 'teknisi'), async (req, res) => {
  const customerId = Number(req.body.customer_id || 0);
  const usernameIn = String(req.body.username || '').trim();
  const routerIdIn = Number(req.body.router_id || 0);
  try {
    let router, username, targetIp;
    if (customerId > 0) {
      const c = q1('SELECT * FROM customers WHERE id=?', customerId);
      if (!c) return res.json({ success: false, message: 'Pelanggan tidak ditemukan.' });
      if (!c.router_id) return res.json({ success: false, message: 'Router pelanggan belum diset.' });
      if (!c.ip) return res.json({ success: false, message: 'IP pelanggan belum tersinkron (pelanggan offline?). Jalankan sinkronisasi dulu.' });
      router = decryptRouter(q1('SELECT * FROM routers WHERE id=?', c.router_id));
      if (!router) return res.json({ success: false, message: 'Router tidak ditemukan.' });
      username = c.pppoe_username; targetIp = c.ip;
    } else if (usernameIn && routerIdIn > 0) {
      router = decryptRouter(q1('SELECT * FROM routers WHERE id=?', routerIdIn));
      if (!router) return res.json({ success: false, message: 'Router tidak ditemukan.' });
      const api = new RouterOSClient({ host: router.ip_address, port: router.api_port || 8728, user: router.api_username, password: router.api_password, timeout: 8000 });
      const ok = await api.connect().catch(() => false);
      if (!ok) { api.disconnect(); return res.json({ success: false, message: 'Gagal konek ke MikroTik ' + router.ip_address }); }
      try {
        const active = await api.comm('/ppp/active/print', { '?name': usernameIn });
        const row = active.find(r => r && r.name === usernameIn && r.address);
        if (!row) return res.json({ success: false, message: `Session ${usernameIn} tidak aktif saat ini.` });
        targetIp = row.address;
      } finally { api.disconnect(); }
      username = usernameIn;
    } else {
      return res.json({ success: false, message: 'Parameter tidak valid.' });
    }
    const lock = remoteLockActive(router.id);
    if (lock && lock.user !== req.session.user.username) {
      return res.json({ success: false, locked: true, message: `Router "${router.lokasi_site || router.ip_address}" sedang diremote oleh ${lock.user} untuk pelanggan ${lock.pppoe} sejak ${formatRemoteSince(lock.since)}. Silakan tunggu sampai selesai.`, lock: { user: lock.user, pppoe: lock.pppoe, since: lock.since } });
    }
    const r = await remoteNatForward({ router, username, targetIp });
    remoteLocks.set(router.id, { user: req.session.user.username, pppoe: username, since: Date.now() });
    return res.json({ success: true, message: `Remote aktif: ${r.url} -> ${targetIp}:${r.toPort}`, port: r.port, url: r.url, ip: targetIp, toPort: r.toPort, router_id: router.id });
  } catch (e) {
    return res.json({ success: false, message: 'Gagal buat remote: ' + (e.message || String(e)) });
  }
});

// ---------- UNMANAGED (scan aktif PPPoE dari MikroTik) ----------
app.get('/unmanaged', requireLogin, async (req, res) => {
  const routers = q('SELECT * FROM routers ORDER BY lokasi_site ASC');
  const packages = q('SELECT * FROM packages ORDER BY nama_paket ASC');
  const pppoeList = q("SELECT pppoe_username FROM customers WHERE pppoe_username IS NOT NULL AND pppoe_username != ''");
  const knownUsers = new Set(pppoeList.map(r => r.pppoe_username));
  const rows = [];
  const down = [];
  for (const raw of routers) {
    const router = decryptRouter(raw);
    const api = new RouterOSClient({
      host: router.ip_address, port: router.api_port || 8728,
      user: router.api_username, password: router.api_password, timeout: 5000
    });
    try {
      const ok = await api.connect();
      if (!ok) { down.push(router.lokasi_site || router.ip_address); api.disconnect(); continue; }
      const active = await api.comm('/ppp/active/print');
      for (const s of active) {
        if (s && s.name && !knownUsers.has(s.name) && !s['!trap']) {
          rows.push({ router_id: router.id, router_name: router.lokasi_site || router.ip_address, username: s.name, ip: s.address || '-', service: s.service || '-', uptime: s.uptime || '-' });
        }
      }
      api.disconnect();
    } catch { down.push(router.lokasi_site || router.ip_address); try { api.disconnect(); } catch {} }
  }
  res.render('unmanaged', { rows, down, routers, packages });
});

// ---------- CUSTOMERS IMPORT ----------
app.get('/customers/import', requireLogin, (req, res) => {
  if (req.query.download === 'template') {
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="template-impor-pelanggan.csv"');
    return res.send('\uFEFF' + "nama,whatsapp,alamat,pppoe_username,router,paket,status\nBudi Santoso,081234567890,Jl. Mawar No.1,budi01,Router Utama,Paket 10 Mbps,aktif\n");
  }
  const routers = q('SELECT * FROM routers ORDER BY lokasi_site ASC');
  const packages = q('SELECT * FROM packages ORDER BY nama_paket ASC');
  res.render('customers_import', { routers, packages, results: null });
});

app.post('/customers/import', requireRole('super_admin'), (req, res) => {
  const csv = String(req.body.csv_data || '').trim();
  if (!csv) { flash(req, 'error', 'Data CSV kosong.'); return res.redirect('/customers/import'); }
  const lines = csv.split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('nama,'));
  const routerMap = {}; q('SELECT id, lokasi_site FROM routers').forEach(r => { routerMap[(r.lokasi_site || '').toLowerCase()] = r.id; });
  const packageMap = {}; q('SELECT id, nama_paket FROM packages').forEach(p => { packageMap[(p.nama_paket || '').toLowerCase()] = p.id; });
  let created = 0, skipped = 0, errors = [];
  const cekPppoe = db.prepare('SELECT id FROM customers WHERE pppoe_username=?');
  const insCust = db.prepare(`INSERT INTO customers (nama_pelanggan, whatsapp, alamat, pppoe_username, router_id, package_id, status, status_koneksi)
    VALUES (?,?,?,?,?,?,?, 'offline')`);
  for (const line of lines) {
    const cols = line.split(',').map(s => s.trim());
    if (cols.length < 2) { errors.push('Baris lewati (kurang kolom): ' + line.slice(0, 60)); skipped++; continue; }
    const [nama, whatsapp, alamat, pppoe, routerName, paketName, status] = cols;
    if (!nama || !pppoe) { errors.push('Lewati: nama/pppoe kosong: ' + line.slice(0, 60)); skipped++; continue; }
    if (cekPppoe.get(pppoe)) { errors.push('Lewati (pppoe sudah ada): ' + pppoe); skipped++; continue; }
    const routerId = routerMap[(routerName || '').toLowerCase()] || null;
    const packageId = packageMap[(paketName || '').toLowerCase()];
    if (!packageId) { errors.push('Lewati (paket tidak dikenal): ' + (paketName || '') + ' untuk ' + nama); skipped++; continue; }
    insCust.run(nama, whatsapp || '', alamat || '', pppoe, routerId, packageId, (status === 'isolir' ? 'isolir' : 'aktif'));
    created++;
  }
  const msg = `Impor selesai: ${created} ditambahkan, ${skipped} dilewati.`;
  flash(req, errors.length ? 'warning' : 'success', msg);
  res.render('customers_import', { routers: q('SELECT * FROM routers ORDER BY lokasi_site ASC'), packages: q('SELECT * FROM packages ORDER BY nama_paket ASC'), results: { created, skipped, errors: errors.slice(0, 20) } });
});

// ---------- WA QUEUE PROCESS ----------
async function processWaQueueInternal(opts = {}) {
  const force = !!opts.force;
  const enabled = String(getSetting('wa_enabled','0')) === '1';
  if (!enabled) return { success:false, message:'WA gateway nonaktif.', sent:0, failed:0, skipped:true };
  // check window
  const now = new Date();
  const hhmm = String(now.getHours()).padStart(2,'0') + ':' + String(now.getMinutes()).padStart(2,'0');
  const mulai = String(getSetting('wa_jam_mulai','07:00'));
  const selesai = String(getSetting('wa_jam_selesai','21:00'));
  if (!force && (hhmm < mulai || hhmm > selesai)) return { success:false, message:`Di luar jam kirim (${mulai}-${selesai}).`, sent:0, failed:0, skipped:true };

  const max = Math.max(1, Number(getSetting('wa_max_per_run','20')));
  const items = q("SELECT * FROM wa_queue WHERE status='pending' AND (scheduled_at IS NULL OR datetime(scheduled_at) <= datetime('now','localtime')) ORDER BY id ASC LIMIT ?", max);
  let sent = 0, failed = 0;
  for (const it of items) {
    const r = await waSend(it.target, it.pesan, it.customer_id, it.tipe);
    if (r.ok) { run("UPDATE wa_queue SET status='sent', sent_at=datetime('now','localtime'), respon=? WHERE id=?", 'OK', it.id); sent++; }
    else {
      const att = Number(it.attempts||0) + 1;
      if (att >= 3) { run("UPDATE wa_queue SET status='failed', attempts=?, respon=? WHERE id=?", att, String(r.message).slice(0,500), it.id); failed++; }
      else { run("UPDATE wa_queue SET attempts=?, scheduled_at=datetime('now','localtime','+15 minutes'), respon=? WHERE id=?", att, String(r.message).slice(0,500), it.id); }
    }
    // small delay between messages
    const delay = Math.max(0, Number(getSetting('wa_delay_detik','15')));
    const jitter = Math.max(0, Number(getSetting('wa_jitter_detik','10')));
    const waitMs = (delay + Math.floor(Math.random() * (jitter + 1))) * 1000;
    if (waitMs > 0) await new Promise(rp => setTimeout(rp, Math.min(waitMs, 120000)));
  }
  return { success:true, message:`WA: ${sent} terkirim, ${failed} gagal permanen.`, sent, failed, processed: items.length };
}

async function runReminderJobInternal(hari, periode) {
  hari = Math.max(0, Math.min(60, Number(hari ?? 0)));
  let sql = `SELECT i.nomor_tagihan, i.periode_bulan, i.total_tagihan, i.batas_bayar, i.customer_id,
        c.nama_pelanggan, c.whatsapp
    FROM invoices i JOIN customers c ON c.id = i.customer_id
    WHERE i.status NOT IN ('paid','lunas') AND date(i.batas_bayar) = date('now','localtime', '+' || ? || ' day')`;
  const params = [hari];
  if (/^\d{4}-\d{2}$/.test(periode || '')) { sql += ' AND i.periode_bulan = ?'; params.push(periode); }
  sql += ' ORDER BY c.nama_pelanggan';
  const rows = q(sql, ...params);
  const tpl = getSetting('wa_tpl_reminder','') || waDefaultTpl('wa_tpl_reminder');
  let queued = 0, skipNoWa = 0, skipDup = 0;
  for (const inv of rows) {
    const target = waNormalizePhone(inv.whatsapp || '');
    if (!target) { skipNoWa++; continue; }
    const dup = q1(`SELECT 1 as x FROM wa_queue WHERE status='pending' AND customer_id=? AND pesan LIKE ? LIMIT 1`, inv.customer_id, '%'+inv.nomor_tagihan+'%');
    if (dup) { skipDup++; continue; }
    run(`INSERT INTO wa_queue (customer_id, tipe, target, pesan, status) VALUES (?,?,?,?, 'pending')`,
      inv.customer_id, 'reminder', target, waRender(tpl, {
        nama: inv.nama_pelanggan, periode: inv.periode_bulan, nominal: rupiah(inv.total_tagihan), nomor: inv.nomor_tagihan, jatuh_tempo: inv.batas_bayar
      }));
    queued++;
  }
  const label = hari === 0 ? 'hari ini' : (hari === 1 ? 'besok' : `H-${hari}`);
  return { success:true, message:`Reminder ${label}: ${queued} antrean baru, ${skipDup} duplikat, ${skipNoWa} tanpa WA.`, queued, skipDup, skipNoWa };
}

async function syncCustomerConnectionsInternal() {
  const routers = q('SELECT * FROM routers ORDER BY id ASC');
  let online = 0, offline = 0, failedRouters = 0;
  const nowStr = new Date().toLocaleString('sv-SE', { hour12: false });
  for (const raw of routers) {
    const router = decryptRouter(raw);
    const customers = q('SELECT id, pppoe_username FROM customers WHERE router_id=?', router.id);
    if (!customers.length) continue;
    const api = new RouterOSClient({ host: router.ip_address, port: router.api_port || 8728, user: router.api_username, password: router.api_password, timeout: 8000 });
    let ok = false;
    try { ok = await api.connect(); } catch {}
    if (!ok) { failedRouters++; api.disconnect(); continue; }
    try {
      const active = await api.comm('/ppp/active/print');
      const byName = new Map();
      for (const row of active) if (row && row.name && row.address) byName.set(row.name, row.address);
      for (const c of customers) {
        const ip = byName.get(c.pppoe_username);
        if (ip) { run("UPDATE customers SET status_koneksi='online', ip=?, last_seen=? WHERE id=?", ip, nowStr, c.id); online++; }
        else { run("UPDATE customers SET status_koneksi='offline' WHERE id=?", c.id); offline++; }
      }
    } catch { failedRouters++; }
    api.disconnect();
  }
  return { success: true, message: `Sinkron koneksi: ${online} online, ${offline} offline${failedRouters ? `, ${failedRouters} router gagal dijangkau` : ''}.`, online, offline };
}

async function autoIsolirInternal() {
  const rows = q(`SELECT i.customer_id, c.pppoe_username, c.router_id
    FROM invoices i JOIN customers c ON c.id = i.customer_id
    WHERE i.status = 'unpaid' AND date(i.batas_bayar) < date('now','localtime') AND c.status = 'aktif'
    GROUP BY i.customer_id`);
  let isolated = 0, secretOk = 0, secretFail = 0, noRouter = 0;
  const byRouter = new Map();
  for (const r of rows) {
    if (!byRouter.has(r.router_id)) byRouter.set(r.router_id, []);
    byRouter.get(r.router_id).push(r);
  }
  for (const [routerId, list] of byRouter) {
    // DB selalu diisolir lebih dulu (walau router gagal, status tetap isolir)
    for (const c of list) { run("UPDATE customers SET status='isolir' WHERE id=?", c.customer_id); isolated++; }
    const router = routerId ? decryptRouter(q1('SELECT * FROM routers WHERE id=?', routerId)) : null;
    if (!router) { noRouter += list.length; continue; }
    const api = new RouterOSClient({ host: router.ip_address, port: router.api_port || 8728, user: router.api_username, password: router.api_password, timeout: 8000 });
    let ok = false;
    try { ok = await api.connect(); } catch {}
    if (!ok) { secretFail += list.length; api.disconnect(); continue; }
    try {
      for (const c of list) {
        try {
          const resp = await api.comm('/ppp/secret/set', { numbers: c.pppoe_username, disabled: 'yes' });
          const bad = resp.find(r => r && (r['!trap'] || r['!fatal']));
          if (bad) throw new Error(bad.message || 'ditolak router');
          const act = await api.comm('/ppp/active/print', { '?name': c.pppoe_username });
          for (const a of act) {
            if (a && a.name === c.pppoe_username && a['.id']) {
              try { await api.comm('/ppp/active/remove', { numbers: a['.id'] }); } catch {}
            }
          }
          secretOk++;
        } catch { secretFail++; }
      }
    } catch { secretFail += list.length; }
    api.disconnect();
  }
  return { success: true, message: `Auto isolir: ${isolated} pelanggan diisolir (${secretOk} secret dimatikan di router, ${noRouter} tanpa router, ${secretFail} gagal di router).`, isolated };
}

// ---------- CRON / SCHEDULER (Node built-in timer) ----------
const cronState = { startedAt: null, timer: null, running: {}, last: {} };

function cronJobDefs() {
  return [
    {
      key: 'wa_queue',
      name: 'Proses Antrian WA',
      desc: 'Mengirim pesan WA yang masih pending di antrean (mengikuti jam kirim & batas per run).',
      defaultEnabled: false,
      defaultInterval: 5, // minutes
      run: async () => processWaQueueInternal(),
    },
    {
      key: 'reminder_h1',
      name: 'Reminder Tagihan H-1',
      desc: 'Masukkan reminder WA untuk tagihan yang jatuh tempo besok ke antrean.',
      defaultEnabled: false,
      defaultInterval: 1440,
      run: async () => runReminderJobInternal(1),
    },
    {
      key: 'reminder_h0',
      name: 'Reminder Tagihan Hari Ini (H-0)',
      desc: 'Masukkan reminder WA untuk tagihan yang jatuh tempo hari ini ke antrean.',
      defaultEnabled: false,
      defaultInterval: 1440,
      run: async () => runReminderJobInternal(0),
    },
    {
      key: 'sync_koneksi',
      name: 'Update Koneksi Pelanggan',
      desc: 'Sinkronkan status online/offline, IP, dan last seen pelanggan dari /ppp/active di semua router.',
      defaultEnabled: true,
      defaultInterval: 5,
      run: async () => syncCustomerConnectionsInternal(),
    },
    {
      key: 'auto_isolir',
      name: 'Auto Isolir Tunggakan',
      desc: 'Isolir pelanggan aktif yang punya tagihan unpaid lewat jatuh tempo: status DB isolir + secret PPPoE dimatikan & sesi diputus di MikroTik.',
      defaultEnabled: false,
      defaultInterval: 1440,
      run: async () => autoIsolirInternal(),
    },
    {
      key: 'remote_cleanup',
      name: 'Bersihkan Rule Remote (NAT)',
      desc: 'Hapus semua rule NAT BILLING-REMOTE-* di semua router (aman dijalankan harian).',
      defaultEnabled: false,
      defaultInterval: 1440,
      run: async () => cleanupRemoteRulesInternal(),
    },
  ];
}

function cronGetConfig(key, def) {
  const enabled = String(getSetting(`cron_${key}_enabled`, def.defaultEnabled ? '1' : '0')) === '1';
  const intervalMin = Math.max(1, Number(getSetting(`cron_${key}_interval_min`, String(def.defaultInterval)) || def.defaultInterval));
  const lastRun = getSetting(`cron_${key}_last_run`, '') || '';
  const lastResult = getSetting(`cron_${key}_last_result`, '') || '';
  const lastStatus = getSetting(`cron_${key}_last_status`, '') || '';
  return { enabled, intervalMin, lastRun, lastResult, lastStatus };
}

function cronSetLast(key, status, result) {
  saveSetting(`cron_${key}_last_run`, nowLocal());
  saveSetting(`cron_${key}_last_status`, status);
  saveSetting(`cron_${key}_last_result`, String(result || '').slice(0, 500));
}

async function cronRunJob(key, opts = {}) {
  const def = cronJobDefs().find(j => j.key === key);
  if (!def) return { success:false, message:'Job tidak ditemukan.' };
  if (cronState.running[key]) return { success:false, message:'Job sedang berjalan.' };
  cronState.running[key] = true;
  try {
    const result = await def.run(opts);
    cronSetLast(key, result.success ? 'ok' : (result.skipped ? 'skip' : 'error'), result.message || JSON.stringify(result));
    cronState.last[key] = { at: nowLocal(), ...result };
    return result;
  } catch (e) {
    const msg = 'Error: ' + (e.message || String(e));
    cronSetLast(key, 'error', msg);
    cronState.last[key] = { at: nowLocal(), success:false, message: msg };
    return { success:false, message: msg };
  } finally {
    cronState.running[key] = false;
  }
}

async function cronTick() {
  for (const def of cronJobDefs()) {
    const cfg = cronGetConfig(def.key, def);
    if (!cfg.enabled) continue;
    if (cronState.running[def.key]) continue;
    const lastRunMs = cfg.lastRun ? Date.parse(cfg.lastRun.replace(' ', 'T')) : 0;
    const dueMs = (lastRunMs || 0) + (cfg.intervalMin * 60 * 1000);
    if (Date.now() < dueMs) continue;
    // run in background (no await blocking other jobs)
    cronRunJob(def.key).then(r => {
      console.log(`[CRON] ${def.key}: ${r.message || r.success}`);
    }).catch(e => console.error(`[CRON] ${def.key} error:`, e.message));
  }
}

function startCronScheduler() {
  if (cronState.timer) return;
  cronState.startedAt = nowLocal();
  // tick every 30 seconds
  cronState.timer = setInterval(() => { cronTick().catch(e => console.error('[CRON] tick error:', e.message)); }, 30 * 1000);
  // initial tick after short delay
  setTimeout(() => { cronTick().catch(() => {}); }, 5000);
  console.log('[CRON] Scheduler aktif (cek tiap 30 detik).');
}

// ---------- CRON PAGE ----------
app.get('/cron', requireRole('super_admin'), (req, res) => {
  const defs = cronJobDefs();
  const jobs = defs.map(def => {
    const cfg = cronGetConfig(def.key, def);
    const lastRunMs = cfg.lastRun ? Date.parse(cfg.lastRun.replace(' ', 'T')) : 0;
    const nextRun = (cfg.enabled && lastRunMs) ? new Date(lastRunMs + cfg.intervalMin * 60 * 1000).toLocaleString('sv-SE', { hour12:false }).replace('T',' ').slice(0,19) : (cfg.enabled ? 'segera' : '-');
    return { ...def, ...cfg, running: !!cronState.running[def.key], nextRun };
  });
  res.render('cron', { jobs, schedulerStartedAt: cronState.startedAt, now: nowLocal() });
});

app.post('/cron', requireRole('super_admin'), (req, res) => {
  const defs = cronJobDefs();
  for (const def of defs) {
    const enabled = req.body[`cron_${def.key}_enabled`] ? '1' : '0';
    const intervalMin = Math.max(1, Number(req.body[`cron_${def.key}_interval_min`] || def.defaultInterval));
    saveSetting(`cron_${def.key}_enabled`, enabled);
    saveSetting(`cron_${def.key}_interval_min`, String(intervalMin));
  }
  flash(req, 'success', 'Pengaturan cron disimpan.');
  res.redirect('/cron');
});

app.post('/cron/run/:key', requireRole('super_admin'), async (req, res) => {
  const key = String(req.params.key || '');
  const r = await cronRunJob(key, { force: true });
  flash(req, r.success ? 'success' : (r.skipped ? 'error' : 'error'), (r.message || (r.success ? 'Job selesai.' : 'Job gagal.')));
  res.redirect('/cron');
});


// ---------- ERROR / 404 ----------
app.use((req, res) => {
  res.status(404).send('Halaman tidak ditemukan');
});

const HOST = process.env.HOST || '0.0.0.0';
app.listen(PORT, HOST, () => {
  console.log(`GoBill berjalan di http://${HOST}:${PORT}`);
  console.log(`Login default: admin / admin123`);
  // Auto-start Baileys WA gateway if enabled
  try {
    if (waGatewayMode() === 'baileys' && String(getSetting('wa_enabled','0')) === '1') {
      startBaileys().then(r => console.log('[WA/Baileys]', r.message)).catch(e => console.error('[WA/Baileys] start error:', e.message));
    }
  } catch (e) { console.error('[WA/Baileys] boot error:', e.message); }

  // Start built-in cron scheduler
  try { startCronScheduler(); } catch (e) { console.error('[CRON] start error:', e.message); }
});
