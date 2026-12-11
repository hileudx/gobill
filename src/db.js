import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.join(process.cwd(), 'data');
fs.mkdirSync(dataDir, { recursive: true });
const dbPath = path.join(dataDir, 'gobill.sqlite');

export const db = new DatabaseSync(dbPath);
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

export function initDb() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      password TEXT NOT NULL,
      name TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'super_admin' CHECK(role IN ('super_admin','teknisi'))
    );

    CREATE TABLE IF NOT EXISTS routers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      lokasi_site TEXT,
      ip_address TEXT NOT NULL,
      api_username TEXT NOT NULL,
      api_password TEXT NOT NULL DEFAULT '',
      api_port INTEGER NOT NULL DEFAULT 8728,
      status TEXT DEFAULT 'unknown',
      last_check TEXT
    );

    CREATE TABLE IF NOT EXISTS packages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nama_paket TEXT NOT NULL,
      harga REAL NOT NULL DEFAULT 0,
      profile_mikrotik TEXT NOT NULL DEFAULT 'default'
    );

    CREATE TABLE IF NOT EXISTS customers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nama_pelanggan TEXT NOT NULL,
      alamat TEXT,
      whatsapp TEXT,
      pppoe_username TEXT,
      router_id INTEGER REFERENCES routers(id) ON DELETE SET NULL,
      package_id INTEGER REFERENCES packages(id) ON DELETE SET NULL,
      status TEXT NOT NULL DEFAULT 'aktif' CHECK(status IN ('aktif','isolir')),
      status_koneksi TEXT DEFAULT 'offline',
      ip TEXT,
      last_seen TEXT,
      created_at TEXT DEFAULT (datetime('now','localtime'))
    );

    CREATE TABLE IF NOT EXISTS invoices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nomor_tagihan TEXT NOT NULL UNIQUE,
      customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
      periode_bulan TEXT NOT NULL,
      total_tagihan REAL NOT NULL DEFAULT 0,
      tanggal_dibuat TEXT,
      batas_bayar TEXT,
      tanggal_lunas TEXT,
      status TEXT NOT NULL DEFAULT 'unpaid'
    );

    CREATE TABLE IF NOT EXISTS payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
      nominal_bayar REAL NOT NULL DEFAULT 0,
      tanggal_bayar TEXT,
      diproses_oleh INTEGER REFERENCES users(id) ON DELETE SET NULL,
      keterangan TEXT
    );

    CREATE TABLE IF NOT EXISTS settings (
      kunci TEXT PRIMARY KEY,
      nilai TEXT
    );

    CREATE TABLE IF NOT EXISTS wa_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_id INTEGER,
      tipe TEXT,
      target TEXT,
      pesan TEXT,
      status TEXT,
      respon TEXT,
      created_at TEXT DEFAULT (datetime('now','localtime'))
    );

    CREATE TABLE IF NOT EXISTS wa_queue (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_id INTEGER,
      tipe TEXT,
      target TEXT,
      pesan TEXT,
      status TEXT NOT NULL DEFAULT 'pending',
      attempts INTEGER NOT NULL DEFAULT 0,
      respon TEXT,
      scheduled_at TEXT DEFAULT (datetime('now','localtime')),
      sent_at TEXT,
      created_at TEXT DEFAULT (datetime('now','localtime'))
    );

    CREATE TABLE IF NOT EXISTS odp (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nama_odp TEXT NOT NULL,
      koordinat TEXT,
      latitude REAL,
      longitude REAL,
      created_at TEXT DEFAULT (datetime('now','localtime'))
    );

    CREATE INDEX IF NOT EXISTS idx_customers_status ON customers(status);
    CREATE INDEX IF NOT EXISTS idx_invoices_customer ON invoices(customer_id);
    CREATE INDEX IF NOT EXISTS idx_invoices_periode ON invoices(periode_bulan);
    CREATE INDEX IF NOT EXISTS idx_wa_queue_status ON wa_queue(status, scheduled_at);
  `);

  // Migrasi kolom port remote modem (dipakai fitur Remote pelanggan nanti)
  const routerCols = db.prepare("PRAGMA table_info(routers)").all().map(r => r.name);
  if (!routerCols.includes('remote_port')) {
    db.exec('ALTER TABLE routers ADD COLUMN remote_port INTEGER DEFAULT 22');
    console.log('[init] Kolom remote_port ditambahkan ke tabel routers');
  }

  const userCount = db.prepare('SELECT COUNT(*) as c FROM users').get().c;
  if (userCount === 0) {
    const hash = bcrypt.hashSync('admin123', 10);
    db.prepare('INSERT INTO users (username, password, name, role) VALUES (?,?,?,?)')
      .run('admin', hash, 'Super Admin', 'super_admin');
    console.log('[init] Default user created: admin / admin123');
  }

  // Default settings
  const defaults = {
    wa_enabled: '0',
    wa_api_url: 'http://127.0.0.1:3000',
    wa_api_token: '',
    wa_device_id: '',
    wa_delay_detik: '15',
    wa_jitter_detik: '10',
    wa_max_per_run: '20',
    wa_jam_mulai: '07:00',
    wa_jam_selesai: '21:00',
    wa_public_base: '',
    wa_kwitansi_image: '1',
  };
  const ins = db.prepare('INSERT OR IGNORE INTO settings (kunci, nilai) VALUES (?,?)');
  for (const [k, v] of Object.entries(defaults)) ins.run(k, v);
}

export function q(sql, ...params) {
  return db.prepare(sql).all(...params);
}
export function q1(sql, ...params) {
  return db.prepare(sql).get(...params);
}
export function run(sql, ...params) {
  return db.prepare(sql).run(...params);
}

export function getSetting(key, def = null) {
  const row = q1('SELECT nilai FROM settings WHERE kunci = ?', key);
  return row ? row.nilai : def;
}
export function saveSetting(key, value) {
  run('INSERT INTO settings (kunci, nilai) VALUES (?,?) ON CONFLICT(kunci) DO UPDATE SET nilai=excluded.nilai', key, String(value));
}

export default db;
