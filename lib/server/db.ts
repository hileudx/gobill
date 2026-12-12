// @ts-nocheck
import 'server-only';
// Data layer: Supabase Postgres bila SUPABASE_DB_URL diset, selain itu SQLite lokal (dev/test).
// API publik dipertahankan (q/q1/run/initDb/getSetting/saveSetting/db) agar callers tidak berubah besar.
// CATATAN: q/q1/run sekarang ASYNC untuk backend Postgres — semua caller wajib await.
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import { Pool } from 'pg';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DB_URL = process.env.SUPABASE_DB_URL || process.env.DATABASE_URL || '';
export const USE_SUPABASE = !!DB_URL;

let pool: any = null;
let sqlite: any = null;

function getPool() {
  if (!pool) {
    pool = new Pool({
      connectionString: DB_URL,
      ssl: DB_URL.includes('supabase') || DB_URL.includes('pooler') ? { rejectUnauthorized: false } : undefined,
      max: 5,
    });
    pool.on('error', (e: any) => console.error('[Supabase] pool error:', e.message));
  }
  return pool;
}

function getSqlite() {
  if (!sqlite) {
    const dataDir = path.join(process.cwd(), 'data');
    fs.mkdirSync(dataDir, { recursive: true });
    sqlite = new DatabaseSync(path.join(dataDir, 'gobill.sqlite'));
    sqlite.exec('PRAGMA journal_mode = WAL;');
    sqlite.exec('PRAGMA foreign_keys = ON;');
  }
  return sqlite;
}

// ---------- konversi dialek SQLite -> Postgres ----------
function toPg(sql: string): string {
  let s = String(sql);
  s = s.replace(/datetime\('now',[ ]*'localtime'\)/gi, "now()");
  s = s.replace(/datetime\('now'\)/gi, "now()");
  s = s.replace(/date\('now',[ ]*'localtime'[ ]*,[ ]*'\+?'[ ]*\|\|[ ]*\?[ ]*\|\|[ ]*' day'\)/gi, "(current_date + (?::int))");
  s = s.replace(/date\('now',[ ]*'localtime'\s*,\s*'\+[ ]*15 minutes'\)/gi, "(current_date + 15)");
  s = s.replace(/datetime\('now',[ ]*'localtime'[ ]*,[ ]*'\+([0-9]+) (minutes|hours|days)'\)/gi, "(now() + interval '$1 $2')");
  s = s.replace(/datetime\('now',[ ]*'localtime',[ ]*'\+[ ]*15 minutes'\)/gi, "(now() + interval '15 minutes')");
  s = s.replace(/datetime\('now',[ ]*'localtime',[ ]*'\+'[ ]*\|\|[ ]*\?[ ]*\|\|[ ]*'[ ]*(\w+)'\)/gi, "(now() + (($1)::int) * interval '1 $1'))");
  s = s.replace(/date\(\s*'now'\s*,\s*'localtime'\s*,[^)]*\)/gi, "current_date");
  s = s.replace(/date\('now',[ ]*'localtime'\)/gi, "current_date");
  s = s.replace(/date\(('now','localtime')\)/gi, "current_date");
  s = s.replace(/datetime\('now',[ ]*'localtime','\+15 minutes'\)/gi, "(now() + interval '15 minutes')");
  s = s.replace(/date\(\s*('now','localtime')\s*\)/gi, "current_date");
  s = s.replace(/datetime\('now',[ ]*'localtime',[ ]*'\+([0-9]+) (minutes|hours|days)'\)/gi, "(now() + interval '$1 $2')");
  s = s.replace(/datetime\('now',[ ]*'localtime',\s*'\+\s*\|\|\s*\?\s*\|\|\s*'[ ]*(\w+)'\)/gi, "(now() + (($1)::int) * interval '1 $1'))");
  s = s.replace(/datetime\('now',[ ]*'localtime',[ ]*'\+?([0-9]+) (\w+)'\)/gi, "(now() + interval '$1 $2')");
  s = s.replace(/datetime\(\s*'now'\s*,\s*'localtime'\s*,[^)]*\)/gi, "now()");
  s = s.replace(/date\(\s*'now'\s*,\s*'localtime'\s*,[^)]*\)/gi, "current_date");
  s = s.replace(/datetime\('now','localtime',\s*'\+\s*\|\|\s*\?\s*\|\|\s*'(\w+)'\)/gi, "(now() + (($1)::int) * interval '1 $1'))");
  s = s.replace(/datetime\((\w+)\)/gi, "($1)::timestamptz");
  s = s.replace(/create table if not exists (\w+)/gi, "CREATE TABLE IF NOT EXISTS $1");
  s = s.replace(/INSERT OR IGNORE INTO/gi, "INSERT INTO");
  s = s.replace(/INSERT OR REPLACE INTO/gi, "INSERT INTO");
  s = s.replace(/ON CONFLICT\((\w+)\) DO UPDATE SET/gi, "ON CONFLICT ($1) DO UPDATE SET");
  s = s.replace(/\|\|/g, "||");
  s = s.replace(/\bdate\(/gi, "date(");
  // postgres: current_date + int ok; date(col) ok; ? placeholders handled separately
  // string concat '%' || i.nomor_tagihan || '%' stays valid in PG
  // datetime(scheduled_at) <= now() handled above -> (scheduled_at)::timestamptz <= now()
  return s;
}

function numbered(sql: string, params: any[]): { text: string; values: any[] } {
  let i = 0;
  const values: any[] = [];
  const text = sql.replace(/\?/g, () => {
    const idx = ++i;
    values.push(params[idx - 1] ?? null);
    return '$' + idx;
  });
  return { text, values };
}

const plain = (v: any): any => {
  if (v == null || typeof v !== 'object') return v;
  if (v instanceof Date) return v.toISOString().replace('T', ' ').slice(0, 19);
  if (Array.isArray(v)) return v.map(plain);
  const out: any = {};
  for (const [k, val] of Object.entries(v)) out[k] = plain(val);
  return out;
};

export async function q(sql: string, ...params: any[]) {
  if (USE_SUPABASE) {
    const { text, values } = numbered(toPg(sql), params);
    const res = await getPool().query(text, values);
    return plain(res.rows);
  }
  return plain(getSqlite().prepare(sql).all(...params));
}

export async function q1(sql: string, ...params: any[]) {
  if (USE_SUPABASE) {
    const { text, values } = numbered(toPg(sql), params);
    const res = await getPool().query(text, values);
    return plain(res.rows[0] ?? null);
  }
  return plain(getSqlite().prepare(sql).get(...params) ?? null);
}

export async function run(sql: string, ...params: any[]) {
  if (USE_SUPABASE) {
    let s = toPg(sql);
    const isInsert = /^\s*insert\b/i.test(s);
    if (isInsert && !/returning\b/i.test(s)) s += ' RETURNING *';
    const { text, values } = numbered(s, params);
    const res = await getPool().query(text, values);
    const id = res.rows?.[0]?.id;
    return { lastInsertRowid: id != null ? Number(id) : 0, changes: res.rowCount ?? 0 };
  }
  return getSqlite().prepare(sql).run(...params);
}

// Jalankan beberapa write dalam SATU transaksi (PG: client khusus; SQLite: blok BEGIN/COMMIT sinkron).
// sqls: array [sql, ...params]. Gagal di tengah -> rollback semua (tidak ada status setengah jadi).
export async function tx(sqls: any[][]) {
  if (USE_SUPABASE) {
    const client = await getPool().connect();
    try {
      await client.query('BEGIN');
      for (const [sql, ...params] of sqls) {
        const { text, values } = numbered(toPg(sql), params);
        await client.query(text, values);
      }
      await client.query('COMMIT');
    } catch (e) {
      try { await client.query('ROLLBACK'); } catch {}
      throw e;
    } finally { client.release(); }
    return;
  }
  const d = getSqlite();
  d.exec('BEGIN');
  try {
    for (const [sql, ...params] of sqls) d.prepare(sql).run(...params);
    d.exec('COMMIT');
  } catch (e) { try { d.exec('ROLLBACK'); } catch {} throw e; }
}

export async function getSetting(key: string, def: any = null) {
  const row = await q1('SELECT nilai FROM settings WHERE kunci = ?', key);
  return row ? row.nilai : def;
}

export async function saveSetting(key: string, value: any) {
  if (USE_SUPABASE) {
    const { text, values } = numbered(toPg('INSERT INTO settings (kunci, nilai) VALUES (?,?) ON CONFLICT(kunci) DO UPDATE SET nilai=excluded.nilai RETURNING kunci'), [key, String(value)]);
    const res = await getPool().query(text, values);
    return { lastInsertRowid: 0, changes: res.rowCount ?? 0 };
  }
  return run(
    'INSERT INTO settings (kunci, nilai) VALUES (?,?) ON CONFLICT(kunci) DO UPDATE SET nilai=excluded.nilai',
    key,
    String(value)
  );
}

// Proxy agar kode lama `db.prepare(...)` tetap jalan di mode SQLite; di mode Supabase lempar error jelas.
export const db: any = new Proxy({}, {
  get(_t, prop) {
    if (prop === 'prepare') {
      return (sql: string) => {
        if (USE_SUPABASE) throw new Error('db.prepare() tidak didukung di mode Supabase — pakai q/q1/run (async). SQL: ' + sql);
        const stmt = getSqlite().prepare(sql);
        return {
          all: (...p: any[]) => plain(stmt.all(...p)),
          get: (...p: any[]) => plain(stmt.get(...p) ?? null),
          run: (...p: any[]) => stmt.run(...p),
        };
      };
    }
    if (prop === 'exec') {
      return (sql: string) => {
        if (USE_SUPABASE) throw new Error('db.exec() tidak didukung di mode Supabase — jalankan supabase/schema.sql via SQL Editor.');
        return getSqlite().exec(sql);
      };
    }
    return undefined;
  },
});

let _initPromise: Promise<void> | null = null;
export function initDb() { if (!_initPromise) _initPromise = _initDb().catch((e) => { _initPromise = null; throw e; }); return _initPromise; }
async function _initDb() {
  if (USE_SUPABASE) {
    // Pastikan tabel ada (schema.sql adalah sumber utama; ini hanya seed idempoten).
    const c = await q1('SELECT COUNT(*) as c FROM users').catch(() => null);
    if (c && Number(c.c) === 0) {
      if (process.env.ADMIN_PASSWORD) { await run('INSERT INTO users (username,password,name,role) VALUES (?,?,?,?)', 'admin', bcrypt.hashSync(process.env.ADMIN_PASSWORD, 10), 'Super Admin', 'super_admin'); console.log('[init] Default user created: admin (password dari env ADMIN_PASSWORD)'); }
      else console.warn('[init] Tabel users kosong dan ADMIN_PASSWORD tidak diset — user awal tidak dibuat.');
    }
    await run("ALTER TABLE customers ADD COLUMN IF NOT EXISTS foto_rumah TEXT").catch(() => {});
    const defaults: Record<string, string> = {
      wa_enabled: '0', wa_api_url: 'http://127.0.0.1:3000', wa_api_token: '', wa_device_id: '',
      wa_delay_detik: '15', wa_jitter_detik: '10', wa_max_per_run: '20', wa_jam_mulai: '07:00',
      wa_jam_selesai: '21:00', wa_public_base: '', wa_kwitansi_image: '1',
    };
    for (const [k, v] of Object.entries(defaults)) {
      await run('INSERT INTO settings (kunci,nilai) VALUES (?,?) ON CONFLICT(kunci) DO NOTHING', k, v);
    }
    return;
  }
  const d = getSqlite();
  d.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT NOT NULL UNIQUE, password TEXT NOT NULL,
      name TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'super_admin' CHECK(role IN ('super_admin','teknisi'))
    );
    CREATE TABLE IF NOT EXISTS routers (
      id INTEGER PRIMARY KEY AUTOINCREMENT, lokasi_site TEXT, ip_address TEXT NOT NULL, api_username TEXT NOT NULL,
      api_password TEXT NOT NULL DEFAULT '', api_port INTEGER NOT NULL DEFAULT 8728, status TEXT DEFAULT 'unknown',
      last_check TEXT, remote_port INTEGER DEFAULT 22
    );
    CREATE TABLE IF NOT EXISTS packages (
      id INTEGER PRIMARY KEY AUTOINCREMENT, nama_paket TEXT NOT NULL, harga REAL NOT NULL DEFAULT 0,
      profile_mikrotik TEXT NOT NULL DEFAULT 'default'
    );
    CREATE TABLE IF NOT EXISTS customers (
      id INTEGER PRIMARY KEY AUTOINCREMENT, nama_pelanggan TEXT NOT NULL, alamat TEXT, whatsapp TEXT, pppoe_username TEXT,
      router_id INTEGER REFERENCES routers(id) ON DELETE SET NULL, package_id INTEGER REFERENCES packages(id) ON DELETE SET NULL,
      status TEXT NOT NULL DEFAULT 'aktif' CHECK(status IN ('aktif','isolir')), status_koneksi TEXT DEFAULT 'offline',
      ip TEXT, last_seen TEXT, foto_rumah TEXT, created_at TEXT DEFAULT (datetime('now','localtime'))
    );
    CREATE TABLE IF NOT EXISTS invoices (
      id INTEGER PRIMARY KEY AUTOINCREMENT, nomor_tagihan TEXT NOT NULL UNIQUE,
      customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE, periode_bulan TEXT NOT NULL,
      total_tagihan REAL NOT NULL DEFAULT 0, tanggal_dibuat TEXT, batas_bayar TEXT, tanggal_lunas TEXT,
      status TEXT NOT NULL DEFAULT 'unpaid'
    );
    CREATE TABLE IF NOT EXISTS payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT, invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
      nominal_bayar REAL NOT NULL DEFAULT 0, tanggal_bayar TEXT,
      diproses_oleh INTEGER REFERENCES users(id) ON DELETE SET NULL, keterangan TEXT
    );
    CREATE TABLE IF NOT EXISTS settings (kunci TEXT PRIMARY KEY, nilai TEXT);
    CREATE TABLE IF NOT EXISTS wa_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT, customer_id INTEGER, tipe TEXT, target TEXT, pesan TEXT, status TEXT,
      respon TEXT, created_at TEXT DEFAULT (datetime('now','localtime'))
    );
    CREATE TABLE IF NOT EXISTS wa_queue (
      id INTEGER PRIMARY KEY AUTOINCREMENT, customer_id INTEGER, tipe TEXT, target TEXT, pesan TEXT,
      status TEXT NOT NULL DEFAULT 'pending', attempts INTEGER NOT NULL DEFAULT 0, respon TEXT,
      scheduled_at TEXT DEFAULT (datetime('now','localtime')), sent_at TEXT, created_at TEXT DEFAULT (datetime('now','localtime'))
    );
    CREATE TABLE IF NOT EXISTS odp (
      id INTEGER PRIMARY KEY AUTOINCREMENT, nama_odp TEXT NOT NULL, koordinat TEXT, latitude REAL, longitude REAL,
      created_at TEXT DEFAULT (datetime('now','localtime'))
    );
    CREATE INDEX IF NOT EXISTS idx_customers_status ON customers(status);
    CREATE INDEX IF NOT EXISTS idx_invoices_customer ON invoices(customer_id);
    CREATE INDEX IF NOT EXISTS idx_invoices_periode ON invoices(periode_bulan);
    CREATE INDEX IF NOT EXISTS idx_wa_queue_status ON wa_queue(status, scheduled_at);
  `);
  // Migrasi DB lama (SQLite): kolom foto_rumah opsional
  try { d.prepare("ALTER TABLE customers ADD COLUMN foto_rumah TEXT").run(); } catch {}
  const userCount = d.prepare('SELECT COUNT(*) as c FROM users').get().c;
  if (userCount === 0) {
    d.prepare('INSERT INTO users (username,password,name,role) VALUES (?,?,?,?)')
      if (process.env.ADMIN_PASSWORD) { d.prepare('INSERT INTO users (username,password,name,role) VALUES (?,?,?,?)').run('admin', bcrypt.hashSync(process.env.ADMIN_PASSWORD, 10), 'Super Admin', 'super_admin'); console.log('[init] Default user created: admin (password dari env ADMIN_PASSWORD)'); }
    else console.warn('[init] Tabel users kosong dan ADMIN_PASSWORD tidak diset — user awal tidak dibuat.');
  }
  const defaults: Record<string, string> = {
    wa_enabled: '0', wa_api_url: 'http://127.0.0.1:3000', wa_api_token: '', wa_device_id: '',
    wa_delay_detik: '15', wa_jitter_detik: '10', wa_max_per_run: '20', wa_jam_mulai: '07:00',
    wa_jam_selesai: '21:00', wa_public_base: '', wa_kwitansi_image: '1',
  };
  const ins = d.prepare('INSERT OR IGNORE INTO settings (kunci,nilai) VALUES (?,?)');
  for (const [k, v] of Object.entries(defaults)) ins.run(k, v);
}

export default db;
