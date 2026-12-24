import path from 'node:path';
import fs from 'node:fs';
import { createClient, type Client } from '@libsql/client';
import pg from 'pg';
import bcrypt from 'bcryptjs';

type Row = Record<string, any>;

let usePG = false;
let pgPool: pg.Pool | null = null;
let sqlite: Client | null = null;
let tursoMode = false;
let inited = false;
let initPromise: Promise<void> | null = null;

function cwd() { return process.cwd(); }

export function isTurso() { return tursoMode; }
export function isPg() { return usePG; }

function normalizeTursoUrl(raw: string) {
  let s = raw.trim();
  for (const p of ['libsql://', 'turso://']) {
    if (s.startsWith(p)) { s = 'https://' + s.slice(p.length); break; }
  }
  return s.replace(/\/+$/, '');
}

function toPg(sql: string): string {
  const conv: Array<[RegExp, string]> = [
    // '+N unit' dengan N sebagai parameter: '?' dipertahankan agar
    // numbered() mengisinya; capture $1 hanya nama unit. (Versi lama
    // menulis (($1)::int) sehingga unit ikut jadi cast — SQL rusak.)
    [/\bdatetime\('now',[ \t]*'localtime',[ \t]*'\+'[ \t]*\|\|[ \t]*\?[ \t]*\|\|[ \t]*'[ \t]*(\w+)'\)/gi, "(now() + ((?)::int) * interval '1 $1')"],
    [/\bdate\('now',[ \t]*'localtime',[ \t]*'\+?'[ \t]*\|\|[ \t]*\?[ \t]*\|\|[ \t]*'[ \t]*day'\)/gi, "(current_date + (?::int))"],
    [/\bdatetime\('now',[ \t]*'localtime',[ \t]*'\+[ \t]*15 minutes'\)/gi, "(now() + interval '15 minutes')"],
    // date(...,'+15 minutes') adalah +15 MENIT lalu diambil tanggalnya,
    // bukan +15 hari (bug lama: "(current_date + 15)").
    [/\bdate\('now',[ \t]*'localtime'[ \t]*,[ \t]*'\+[ \t]*([0-9]+) (minutes|hours|days)'\)/gi, "((now() + interval '$1 $2')::date)"],
    [/\bdatetime\('now',[ \t]*'localtime',[ \t]*'\+([0-9]+) (minutes|hours|days)'\)/gi, "(now() + interval '$1 $2')"],
    [/\bdatetime\('now',[ \t]*'localtime'\)/gi, 'now()'],
    [/\bdatetime\('now'\)/gi, 'now()'],
    [/\bdate\('now',[ \t]*'localtime'\)/gi, 'current_date'],
    // Modifier date() lain yang tidak dikenal: jangan diam-diam membuang
    // modifier (menggeser tanggal target); biarkan Postgres menolaknya
    // agar ketahuan, bukan salah tanggal senyap. Jalur aplikasi kini
    // menghitung tanggal target sendiri (lib/server/time.ts).
    [/\bdatetime\('now',[ \t]*'localtime',[ \t]*'\+?([0-9]+) (\w+)'\)/gi, "(now() + interval '$1 $2')"],
    [/\bdatetime\(\s*'now'\s*,\s*'localtime'\s*,[^)]*\)/gi, 'now()'],
    [/\bdatetime\((\w+)\)/gi, '($1)::timestamptz'],
    [/\bINSERT OR IGNORE INTO\b/gi, 'INSERT INTO'],
    [/\bINSERT OR REPLACE INTO\b/gi, 'INSERT INTO'],
  ];
  let s = sql;
  for (const [re, rep] of conv) s = s.replace(re, rep);
  return s;
}

function toSqlite(sql: string): string {
  return sql.replace(/\bilike\b/gi, 'LIKE');
}

function numbered(sql: string, params: any[]): { text: string; values: any[] } {
  let out = '';
  let idx = 0;
  const values: any[] = [];
  let inStr = false;
  for (let i = 0; i < sql.length; i++) {
    const c = sql[i];
    if (inStr) {
      out += c;
      if (c === "'") {
        if (sql[i + 1] === "'") { out += sql[i + 1]; i++; }
        else inStr = false;
      }
      continue;
    }
    if (c === "'") { inStr = true; out += c; continue; }
    if (c === '?') {
      idx++;
      out += '$' + idx;
      values.push(idx - 1 < params.length ? params[idx - 1] : null);
      continue;
    }
    out += c;
  }
  return { text: out, values };
}

function plain(v: any): any {
  if (v === null || v === undefined) return null;
  if (typeof v === 'bigint') {
    const n = Number(v);
    return Number.isSafeInteger(n) ? n : v.toString();
  }
  if (v instanceof Date) return v.toISOString().replace('T', ' ').replace('Z', '').slice(0, 19);
  if (Buffer.isBuffer(v)) return v.toString('utf8');
  if (typeof v === 'object' && v !== null && 'value' in v && 'valid' in v) {
    // pg numeric-like
    return (v as any).valid ? Number((v as any).value) : null;
  }
  return v;
}

function normalizeRow(row: any): Row {
  const out: Row = {};
  for (const [k, v] of Object.entries(row || {})) out[k] = plain(v);
  return out;
}

export async function openDB() {
  if (sqlite || pgPool) return;
  const tursoUrl = process.env.TURSO_DATABASE_URL?.trim();
  const forceSqlite = process.env.GOBILL_FORCE_SQLITE === '1';
  if (tursoUrl && !forceSqlite) {
    const token = process.env.TURSO_AUTH_TOKEN;
    if (!token) throw new Error('TURSO_DATABASE_URL disetel tapi TURSO_AUTH_TOKEN kosong');
    const url = normalizeTursoUrl(tursoUrl);
    sqlite = createClient({ url, authToken: token });
    tursoMode = true;
    usePG = false;
    // URL Turso tidak dilog utuh (host database tidak perlu tersebar di log).
    console.log('[db] Turso aktif');
    return;
  }
  const dbUrl = !forceSqlite ? (process.env.SUPABASE_DB_URL || process.env.DATABASE_URL || '') : '';
  if (dbUrl) {
    usePG = true;
    tursoMode = false;
    pgPool = new pg.Pool({ connectionString: dbUrl });
    console.log('[db] Postgres aktif');
    return;
  }
  const dataDir = path.resolve(process.env.GOBILL_DATA_DIR || path.join(cwd(), 'data'));
  fs.mkdirSync(dataDir, { recursive: true });
  const dbPath = path.join(dataDir, 'gobill.sqlite');
  sqlite = createClient({ url: 'file:' + dbPath });
  tursoMode = false;
  usePG = false;
  // Path DB tidak dilog utuh; cukup nama file untuk diagnosis.
  console.log('[db] SQLite lokal: gobill.sqlite');
}

export async function queryAll(sqlText: string, params: any[] = [], internal = false): Promise<Row[]> {
  if (!internal) await ensureDb();
  if (usePG && pgPool) {
    const { text, values } = numbered(toPg(sqlText), params);
    const res = await pgPool.query(text, values);
    return res.rows.map(normalizeRow);
  }
  const res = await sqlite!.execute({ sql: toSqlite(sqlText), args: params as any[] });
  return res.rows.map((r: any) => {
    const out: Row = {};
    // libsql returns objects keyed by column names
    for (const k of Object.keys(r)) out[k] = plain((r as any)[k]);
    return out;
  });
}

export async function queryOne(sqlText: string, params: any[] = [], internal = false): Promise<Row | null> {
  const rows = await queryAll(sqlText, params, internal);
  return rows[0] ?? null;
}

export async function queryExec(sqlText: string, params: any[] = [], internal = false): Promise<{ lastInsertId: number; changes: number }> {
  if (!internal) await ensureDb();
  if (usePG && pgPool) {
    let s = toPg(sqlText);
    const isInsert = /^\s*insert\b/i.test(s);
    if (isInsert && !/\breturning\b/i.test(s)) s += ' RETURNING *';
    const { text, values } = numbered(s, params);
    const res = await pgPool.query(text, values);
    let lastInsertId = 0;
    if (res.rows && res.rows.length > 0) {
      const row = res.rows[0] as any;
      if (row && row.id != null) lastInsertId = Number(row.id);
    }
    const changes = typeof res.rowCount === 'number' ? res.rowCount : (res.rows?.length || 0);
    return { lastInsertId, changes };
  }
  const res = await sqlite!.execute({ sql: toSqlite(sqlText), args: params as any[] });
  const lastInsertId = res.lastInsertRowid != null ? Number(res.lastInsertRowid) : 0;
  const changes = Number(res.rowsAffected ?? 0);
  return { lastInsertId, changes };
}

export async function txExec(sqls: any[][]): Promise<void> {
  await ensureDb();
  if (usePG && pgPool) {
    const client = await pgPool.connect();
    try {
      await client.query('BEGIN');
      for (const item of sqls) {
        if (!item || item.length === 0) continue;
        const [sqlText, ...params] = item;
        const { text, values } = numbered(toPg(String(sqlText)), params);
        await client.query(text, values);
      }
      await client.query('COMMIT');
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }
    return;
  }
  // libsql transaction
  const tx = await sqlite!.transaction('write');
  try {
    for (const item of sqls) {
      if (!item || item.length === 0) continue;
      const [sqlText, ...params] = item;
      await tx.execute({ sql: toSqlite(String(sqlText)), args: params as any[] });
    }
    await tx.commit();
  } catch (e) {
    await tx.rollback();
    throw e;
  }
}

export async function txExecResult(sqls: any[][]): Promise<number[]> {
  await ensureDb();
  if (usePG && pgPool) {
    const client = await pgPool.connect();
    try {
      await client.query('BEGIN');
      const out: number[] = [];
      for (const item of sqls) {
        if (!item || item.length === 0) { out.push(0); continue; }
        const [sqlText, ...params] = item;
        const { text, values } = numbered(toPg(String(sqlText)), params);
        const r = await client.query(text, values);
        out.push(r.rowCount ?? 0);
      }
      await client.query('COMMIT');
      return out;
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }
  }
  const tx = await sqlite!.transaction('write');
  try {
    const out: number[] = [];
    for (const item of sqls) {
      if (!item || item.length === 0) { out.push(0); continue; }
      const [sqlText, ...params] = item;
      const r = await tx.execute({ sql: toSqlite(String(sqlText)), args: params as any[] });
      out.push(Number(r.rowsAffected ?? 0));
    }
    await tx.commit();
    return out;
  } catch (e) {
    await tx.rollback();
    throw e;
  }
}

// Transaksi interaktif: fn menerima handle query/exec yang semuanya berjalan
// di transaksi yang sama, berurutan (setiap statement di-await), dan kegagalan
// apa pun me-rollback seluruh transaksi. Dipakai untuk cek-lalu-tulis yang
// harus atomik (mis. pelunasan tagihan), yang tidak bisa dinyatakan sebagai
// daftar statement tetap txExec/txExecResult karena keputusannya bergantung
// pada hasil baca di dalam transaksi.
// - Postgres: satu client dari pool, BEGIN ... COMMIT/ROLLBACK eksplisit.
//   Pemanggil yang butuh serialisasi per baris harus mengunci barisnya
//   (SELECT ... FOR UPDATE); READ COMMITTED saja tidak cukup untuk
//   cek-lalu-tulis.
// - SQLite lokal & Turso (libsql): transaction('write') = BEGIN IMMEDIATE,
//   kunci tulis dipegang selama transaksi sehingga penulis lain tidak bisa
//   menyela di antara cek dan tulis (mereka menunggu atau kena busy/locked).
// fn hanya boleh berisi operasi DB pada handle tx: bila COMMIT gagal atau
// pemanggil me-retry, fn bisa berjalan ulang, jadi efek samping di luar DB
// (jaringan, WA, dsb.) harus dilakukan setelah txRun kembali.
export type Tx = {
  queryAll: (sqlText: string, params?: any[]) => Promise<Row[]>;
  queryOne: (sqlText: string, params?: any[]) => Promise<Row | null>;
  exec: (sqlText: string, params?: any[]) => Promise<{ changes: number }>;
};

export async function txRun<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  await ensureDb();
  if (usePG && pgPool) {
    const client = await pgPool.connect();
    try {
      await client.query('BEGIN');
      const queryAll = async (sqlText: string, params: any[] = []): Promise<Row[]> => {
        const { text, values } = numbered(toPg(sqlText), params);
        const res = await client.query(text, values);
        return res.rows.map(normalizeRow);
      };
      const tx: Tx = {
        queryAll,
        queryOne: async (sqlText, params = []) => (await queryAll(sqlText, params))[0] ?? null,
        exec: async (sqlText, params = []) => {
          const { text, values } = numbered(toPg(sqlText), params);
          const res = await client.query(text, values);
          return { changes: res.rowCount ?? 0 };
        },
      };
      const out = await fn(tx);
      await client.query('COMMIT');
      return out;
    } catch (e) {
      await client.query('ROLLBACK').catch(() => {});
      throw e;
    } finally {
      client.release();
    }
  }
  const tx0 = await sqlite!.transaction('write');
  try {
    const queryAll = async (sqlText: string, params: any[] = []): Promise<Row[]> => {
      const res = await tx0.execute({ sql: toSqlite(sqlText), args: params as any[] });
      return res.rows.map((r: any) => {
        const out: Row = {};
        for (const k of Object.keys(r)) out[k] = plain((r as any)[k]);
        return out;
      });
    };
    const tx: Tx = {
      queryAll,
      queryOne: async (sqlText, params = []) => (await queryAll(sqlText, params))[0] ?? null,
      exec: async (sqlText, params = []) => {
        const res = await tx0.execute({ sql: toSqlite(sqlText), args: params as any[] });
        return { changes: Number(res.rowsAffected ?? 0) };
      },
    };
    const out = await fn(tx);
    await tx0.commit();
    return out;
  } catch (e) {
    await tx0.rollback().catch(() => {});
    throw e;
  }
}

export async function getSetting(key: string, def = ''): Promise<string> {
  const row = await queryOne('SELECT nilai FROM settings WHERE kunci = ?', [key]);
  if (!row || row.nilai == null) return def;
  return String(row.nilai);
}
export async function saveSetting(key: string, value: string) {
  await queryExec('INSERT INTO settings (kunci, nilai) VALUES (?,?) ON CONFLICT(kunci) DO UPDATE SET nilai=excluded.nilai', [key, value]);
}

export const defaultSettings: Record<string, string> = {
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

// Seed super_admin pertama hanya dari env pemilik. Tidak ada password default:
// ADMIN_PASSWORD wajib >= 12 karakter bila dipakai seed. ADMIN_USERNAME
// opsional (default "admin"). Hanya berjalan saat tabel users kosong.
async function seedAdminIfEmpty() {
  const c = await queryOne('SELECT COUNT(*) as c FROM users', [], true);
  if (!c || Number(c.c) !== 0) return;
  const pw = process.env.ADMIN_PASSWORD || '';
  if (!pw) {
    if (process.env.GOBILL_SEED_ADMIN123) {
      console.error('[init] GOBILL_SEED_ADMIN123 sudah tidak didukung (password default dihapus demi keamanan). Isi ADMIN_PASSWORD (minimal 12 karakter) lalu restart untuk membuat super_admin pertama.');
    } else {
      console.log('[init] Tabel users kosong dan ADMIN_PASSWORD tidak diset — user awal tidak dibuat.');
    }
    return;
  }
  if (pw.length < 12) {
    throw new Error('ADMIN_PASSWORD terlalu pendek untuk seed super_admin: minimal 12 karakter. Perbaiki env lalu restart aplikasi.');
  }
  const username = (process.env.ADMIN_USERNAME || 'admin').trim();
  if (username.length < 3) {
    throw new Error('ADMIN_USERNAME terlalu pendek untuk seed super_admin: minimal 3 karakter. Perbaiki env lalu restart aplikasi.');
  }
  const hash = await bcrypt.hash(pw, 10);
  await queryExec('INSERT INTO users (username,password,name,role) VALUES (?,?,?,?)', [username, hash, 'Super Admin', 'super_admin'], true);
  console.log(`[init] Super admin awal dibuat: ${username} (password dari env ADMIN_PASSWORD). Hapus ADMIN_PASSWORD dari env setelah login pertama.`);
}

// Peringatan init terstruktur: kegagalan DDL idempoten (index unik, kolom
// tambahan, tabel pendukung) tidak boleh diam — jaminan yang hilang harus
// terlihat di log beserta cara memeriksanya — tetapi juga tidak boleh
// membuat init gagal total hanya karena data duplikat lama.
function warnInit(what: string, e: any, remedy: string) {
  console.warn(`[init] PERINGATAN: ${what} gagal (${e?.message || e}). ${remedy}`);
}
function warnUniqueIndex(name: string, e: any, consequence: string, checkQuery: string) {
  warnInit(`index unik ${name} dibuat`, e,
    `Kemungkinan ada data duplikat lama, sehingga ${consequence} TIDAK aktif. ` +
    `Periksa: ${checkQuery} — backup dulu, bersihkan duplikat, lalu restart aplikasi agar index dibuat.`);
}

async function initDb() {
  await openDB();
  if (usePG) {
    // Mode Postgres: skema inti TIDAK dibuat otomatis (hanya tabel
    // pendukung di bawah yang IF NOT EXISTS). Periksa keberadaan tabel
    // inti dulu dan gagal dengan pesan remediasi yang jelas, bukan error
    // "relation does not exist" acak di request pertama.
    const requiredTables = ['users', 'routers', 'packages', 'customers', 'invoices',
      'payments', 'settings', 'wa_logs', 'wa_queue', 'odp', 'olts'];
    const existing = await queryAll(
      "SELECT table_name FROM information_schema.tables WHERE table_schema = current_schema()",
      [], true,
    );
    const existingNames = new Set(existing.map(r => String(r.table_name)));
    const missing = requiredTables.filter(t => !existingNames.has(t));
    if (missing.length) {
      throw new Error(
        `[init] Skema Postgres belum lengkap: tabel ${missing.join(', ')} tidak ditemukan. ` +
        'GoBill mode Postgres tidak membuat skema inti otomatis. Buat skema inti ' +
        '(DDL setara jalur SQLite di lib/server/db.ts, sesuaikan tipe SERIAL/timestamp) ' +
        'atau pulihkan backup database, lalu restart aplikasi. Alternatif: kosongkan ' +
        'DATABASE_URL/SUPABASE_DB_URL untuk memakai SQLite lokal.',
      );
    }
    await seedAdminIfEmpty();
    await queryExec("ALTER TABLE customers ADD COLUMN IF NOT EXISTS foto_rumah TEXT", [], true).catch((e: any) => warnInit('kolom customers.foto_rumah ditambahkan', e, 'Upload foto rumah bisa gagal sampai kolom ini ada.'));
    await queryExec("ALTER TABLE payments ADD COLUMN IF NOT EXISTS metode TEXT DEFAULT ''", [], true).catch((e: any) => warnInit('kolom payments.metode ditambahkan', e, 'Pencatatan metode pembayaran bisa gagal sampai kolom ini ada.'));
    await queryExec("ALTER TABLE users ADD COLUMN IF NOT EXISTS session_version BIGINT NOT NULL DEFAULT 0", [], true).catch((e: any) => warnInit('kolom users.session_version ditambahkan', e, 'Pencabutan sesi bisa gagal sampai kolom ini ada.'));
    await queryExec("ALTER TABLE packages ADD COLUMN IF NOT EXISTS tipe TEXT DEFAULT 'pppoe'", [], true).catch((e: any) => warnInit('kolom packages.tipe ditambahkan', e, 'Pembedaan paket PPPoE/hotspot bisa gagal sampai kolom ini ada.'));
    await queryExec("ALTER TABLE packages ADD COLUMN IF NOT EXISTS durasi TEXT DEFAULT ''", [], true).catch((e: any) => warnInit('kolom packages.durasi ditambahkan', e, 'Paket hotspot berdurasi bisa gagal sampai kolom ini ada.'));
    await queryExec(`CREATE TABLE IF NOT EXISTS hotspot_vouchers (
      id SERIAL PRIMARY KEY, router_id INTEGER, package_id INTEGER, batch_id TEXT DEFAULT '',
      username TEXT NOT NULL, password TEXT NOT NULL DEFAULT '', mode TEXT NOT NULL DEFAULT 'voucher',
      profile TEXT NOT NULL DEFAULT 'default', nama_paket TEXT DEFAULT '', harga REAL NOT NULL DEFAULT 0,
      durasi TEXT DEFAULT '', status TEXT NOT NULL DEFAULT 'aktif', created_by INTEGER, created_at TEXT DEFAULT ''
    )`, [], true).catch((e: any) => warnInit('tabel hotspot_vouchers dibuat', e, 'Fitur voucher hotspot akan error sampai tabel ini ada.'));
    await queryExec('CREATE UNIQUE INDEX IF NOT EXISTS uq_hotspot_router_username ON hotspot_vouchers(router_id, username)', [], true).catch((e: any) => warnUniqueIndex('uq_hotspot_router_username', e, 'jaminan username voucher unik per router', 'SELECT router_id, username, COUNT(*) AS c FROM hotspot_vouchers GROUP BY router_id, username HAVING COUNT(*) > 1;'));
    // Outbox sinkronisasi DB<->MikroTik, lease cron/WA, idempotency batch
    // hotspot, dan kolom antrean WA (invoice_id + dedup_key). Semua
    // idempoten; kegagalan index unik dedup_key diperingatkan, bukan crash.
    await queryExec(`CREATE TABLE IF NOT EXISTS sync_jobs (
      id SERIAL PRIMARY KEY, kind TEXT NOT NULL, payload TEXT NOT NULL DEFAULT '{}',
      dedup_key TEXT, customer_id INTEGER, router_id INTEGER,
      status TEXT NOT NULL DEFAULT 'pending', attempts INTEGER NOT NULL DEFAULT 0,
      last_error TEXT NOT NULL DEFAULT '', next_attempt_at TEXT,
      created_at TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL DEFAULT ''
    )`, [], true).catch((e: any) => warnInit('tabel sync_jobs dibuat', e, 'Outbox sinkronisasi MikroTik akan error sampai tabel ini ada.'));
    await queryExec(`CREATE TABLE IF NOT EXISTS cron_leases (
      name TEXT PRIMARY KEY, token TEXT NOT NULL DEFAULT '', expires_at TEXT, acquired_at TEXT
    )`, [], true).catch((e: any) => warnInit('tabel cron_leases dibuat', e, 'Lease cron/antrean WA akan error sampai tabel ini ada.'));
    await queryExec(`CREATE TABLE IF NOT EXISTS hotspot_batches (
      idempotency_key TEXT PRIMARY KEY, batch_id TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT ''
    )`, [], true).catch((e: any) => warnInit('tabel hotspot_batches dibuat', e, 'Idempotency generate voucher akan error sampai tabel ini ada.'));
    await queryExec('CREATE INDEX IF NOT EXISTS idx_sync_jobs_due ON sync_jobs(status, next_attempt_at)', [], true).catch((e: any) => warnInit('index idx_sync_jobs_due dibuat', e, 'Query outbox sinkronisasi bisa lambat, fungsi tetap jalan.'));
    await queryExec("ALTER TABLE hotspot_vouchers ADD COLUMN IF NOT EXISTS sync_status TEXT NOT NULL DEFAULT 'synced'", [], true).catch((e: any) => warnInit('kolom hotspot_vouchers.sync_status ditambahkan', e, 'Status sinkronisasi voucher bisa gagal sampai kolom ini ada.'));
    await queryExec('ALTER TABLE wa_queue ADD COLUMN IF NOT EXISTS invoice_id INTEGER', [], true).catch((e: any) => warnInit('kolom wa_queue.invoice_id ditambahkan', e, 'Validasi ulang antrean WA per tagihan bisa gagal sampai kolom ini ada.'));
    await queryExec('ALTER TABLE wa_queue ADD COLUMN IF NOT EXISTS dedup_key TEXT', [], true).catch((e: any) => warnInit('kolom wa_queue.dedup_key ditambahkan', e, 'Dedupe antrean WA bisa gagal sampai kolom ini ada.'));
    await queryExec('CREATE UNIQUE INDEX IF NOT EXISTS uq_wa_queue_dedup ON wa_queue(dedup_key)', [], true).catch((e: any) => {
      console.warn(`[init] PERINGATAN: index unik uq_wa_queue_dedup gagal dibuat (${e?.message || e}). Kemungkinan ada wa_queue.dedup_key duplikat lama, sehingga dedupe antrean WA TIDAK dijamin index. Periksa: SELECT dedup_key, COUNT(*) AS c FROM wa_queue WHERE dedup_key IS NOT NULL GROUP BY dedup_key HAVING COUNT(*) > 1; — backup dulu, bersihkan duplikat, lalu restart aplikasi.`);
    });
    await queryExec('CREATE UNIQUE INDEX IF NOT EXISTS uq_invoices_customer_periode ON invoices(customer_id, periode_bulan)', [], true).catch((e: any) => warnUniqueIndex('uq_invoices_customer_periode', e, 'jaminan satu tagihan per pelanggan per periode', 'SELECT customer_id, periode_bulan, COUNT(*) AS c FROM invoices GROUP BY customer_id, periode_bulan HAVING COUNT(*) > 1;'));
    // Satu baris payments per tagihan (pelunasan penuh; tidak ada pembayaran
    // parsial di aplikasi ini). Ini pagar terakhir anti pembayaran ganda di
    // samping transaksi kondisional di pay_invoice. Sengaja toleran-gagal:
    // data duplikat lama tidak boleh membuat init DB gagal total, tapi
    // kegagalannya tidak boleh diam — tanpa index ini jaminannya hilang.
    await queryExec('CREATE UNIQUE INDEX IF NOT EXISTS uq_payments_invoice ON payments(invoice_id)', [], true).catch((e: any) => {
      console.warn(`[init] PERINGATAN: index unik uq_payments_invoice gagal dibuat (${e?.message || e}). Kemungkinan ada payments duplikat lama untuk invoice_id yang sama, sehingga perlindungan anti pembayaran ganda dari index TIDAK aktif (transaksi kondisional pay_invoice tetap berjalan). Periksa: SELECT invoice_id, COUNT(*) AS c FROM payments GROUP BY invoice_id HAVING COUNT(*) > 1; — backup dulu, hapus baris duplikat yang salah (sisakan satu yang benar per tagihan), lalu restart aplikasi agar index dibuat.`);
    });
    // Username PPPoE unik (case-insensitive, abaikan kosong): pagar
    // konkuren di samping cek aplikasi. Toleran-gagal seperti
    // uq_payments_invoice: duplikat lama tidak membuat init gagal total,
    // tapi kegagalannya diperingatkan keras. Nomor WA ternormalisasi
    // TIDAK di-index: tidak ada kolom ternormalisasi dan normalisasi
    // 08->62 tidak bisa dinyatakan portabel sebagai expression index
    // SQLite/Postgres tanpa migrasi kolom baru; cek aplikasi tetap jalan.
    await queryExec("CREATE UNIQUE INDEX IF NOT EXISTS uq_customers_pppoe_username ON customers(lower(pppoe_username)) WHERE pppoe_username IS NOT NULL AND pppoe_username <> ''", [], true).catch((e: any) => {
      console.warn(`[init] PERINGATAN: index unik uq_customers_pppoe_username gagal dibuat (${e?.message || e}). Kemungkinan ada pppoe_username duplikat lama, sehingga jaminan username PPPoE unik TIDAK aktif (cek aplikasi tetap berjalan, tapi bisa ditembus konkuren). Periksa: SELECT lower(pppoe_username) AS u, COUNT(*) AS c FROM customers WHERE pppoe_username IS NOT NULL AND pppoe_username <> '' GROUP BY lower(pppoe_username) HAVING COUNT(*) > 1; — backup dulu, perbaiki username duplikat, lalu restart aplikasi agar index dibuat.`);
    });
    for (const [k, v] of Object.entries(defaultSettings)) {
      await queryExec('INSERT INTO settings (kunci,nilai) VALUES (?,?) ON CONFLICT(kunci) DO NOTHING', [k, v], true)
        .catch((e: any) => warnInit(`setting default ${k} disimpan`, e, 'Nilai default setting ini mungkin kosong.'));
    }
    return;
  }

  // SQLite / Turso
  // Foreign key eksplisit ON untuk SQLite lokal agar ON DELETE
  // CASCADE/SET NULL dan penolakan referensi menggantung benar-benar
  // berlaku (libsql lokal saat ini default ON dan pragma bertahan antar
  // execute/transaksi — diverifikasi di scripts/test-db-init-s5.mjs —
  // tetapi jangan bergantung pada default itu). Untuk Turso remote
  // pragma per-koneksi tidak dijamin bertahan antar request HTTP, jadi
  // tidak diklaim: integritas di sana bertumpu pada guard aplikasi.
  if (!tursoMode) {
    await sqlite!.execute('PRAGMA foreign_keys=ON');
    const fk = await sqlite!.execute('PRAGMA foreign_keys');
    const fkOn = Number((fk.rows[0] as any)?.foreign_keys ?? 0) === 1;
    if (!fkOn) {
      console.warn('[init] PERINGATAN: PRAGMA foreign_keys tidak aktif di SQLite lokal; cascade/set-null dan penolakan FK menggantung TIDAK dijamin engine.');
    }
  }
  const stmts = [
    `CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT NOT NULL UNIQUE, password TEXT NOT NULL,
      name TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'super_admin' CHECK(role IN ('super_admin','admin','teknisi')), permissions TEXT NOT NULL DEFAULT '',
      session_version INTEGER NOT NULL DEFAULT 0
    )`,
    `CREATE TABLE IF NOT EXISTS routers (
      id INTEGER PRIMARY KEY AUTOINCREMENT, lokasi_site TEXT, ip_address TEXT NOT NULL, api_username TEXT NOT NULL,
      api_password TEXT NOT NULL DEFAULT '', api_port INTEGER NOT NULL DEFAULT 8728, status TEXT DEFAULT 'unknown',
      last_check TEXT, remote_port INTEGER DEFAULT 18080
    )`,
    `CREATE TABLE IF NOT EXISTS packages (
      id INTEGER PRIMARY KEY AUTOINCREMENT, nama_paket TEXT NOT NULL, harga REAL NOT NULL DEFAULT 0,
      profile_mikrotik TEXT NOT NULL DEFAULT 'default', tipe TEXT NOT NULL DEFAULT 'pppoe',
      durasi TEXT NOT NULL DEFAULT ''
    )`,
    `CREATE TABLE IF NOT EXISTS customers (
      id INTEGER PRIMARY KEY AUTOINCREMENT, nama_pelanggan TEXT NOT NULL, alamat TEXT, whatsapp TEXT, pppoe_username TEXT,
      router_id INTEGER REFERENCES routers(id) ON DELETE SET NULL, package_id INTEGER REFERENCES packages(id) ON DELETE SET NULL,
      status TEXT NOT NULL DEFAULT 'aktif' CHECK(status IN ('aktif','isolir')), status_koneksi TEXT DEFAULT 'offline',
      ip TEXT, last_seen TEXT, foto_rumah TEXT, created_at TEXT DEFAULT (datetime('now','localtime'))
    )`,
    `CREATE TABLE IF NOT EXISTS invoices (
      id INTEGER PRIMARY KEY AUTOINCREMENT, nomor_tagihan TEXT NOT NULL UNIQUE,
      customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE, periode_bulan TEXT NOT NULL,
      total_tagihan REAL NOT NULL DEFAULT 0, tanggal_dibuat TEXT, batas_bayar TEXT, tanggal_lunas TEXT,
      status TEXT NOT NULL DEFAULT 'unpaid'
    )`,
    `CREATE TABLE IF NOT EXISTS payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT, invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
      nominal_bayar REAL NOT NULL DEFAULT 0, tanggal_bayar TEXT,
      diproses_oleh INTEGER REFERENCES users(id) ON DELETE SET NULL, keterangan TEXT, metode TEXT DEFAULT ''
    )`,
    `CREATE TABLE IF NOT EXISTS settings (kunci TEXT PRIMARY KEY, nilai TEXT)`,
    `CREATE TABLE IF NOT EXISTS wa_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT, customer_id INTEGER, tipe TEXT, target TEXT, pesan TEXT, status TEXT,
      respon TEXT, created_at TEXT DEFAULT (datetime('now','localtime'))
    )`,
    `CREATE TABLE IF NOT EXISTS wa_queue (
      id INTEGER PRIMARY KEY AUTOINCREMENT, customer_id INTEGER, invoice_id INTEGER, tipe TEXT, target TEXT, pesan TEXT,
      dedup_key TEXT,
      status TEXT NOT NULL DEFAULT 'pending', attempts INTEGER NOT NULL DEFAULT 0, respon TEXT,
      scheduled_at TEXT DEFAULT (datetime('now','localtime')), sent_at TEXT, created_at TEXT DEFAULT (datetime('now','localtime'))
    )`,
    `CREATE TABLE IF NOT EXISTS odp (
      id INTEGER PRIMARY KEY AUTOINCREMENT, nama_odp TEXT NOT NULL, koordinat TEXT, latitude REAL, longitude REAL,
      created_at TEXT DEFAULT (datetime('now','localtime'))
    )`,
    `CREATE TABLE IF NOT EXISTS olts (
      id INTEGER PRIMARY KEY AUTOINCREMENT, nama_olt TEXT NOT NULL, lokasi TEXT, url_remote TEXT,
      created_at TEXT DEFAULT (datetime('now','localtime'))
    )`,
    `CREATE TABLE IF NOT EXISTS hotspot_vouchers (
      id INTEGER PRIMARY KEY AUTOINCREMENT, router_id INTEGER REFERENCES routers(id) ON DELETE SET NULL,
      package_id INTEGER REFERENCES packages(id) ON DELETE SET NULL, batch_id TEXT NOT NULL DEFAULT '',
      username TEXT NOT NULL, password TEXT NOT NULL DEFAULT '', mode TEXT NOT NULL DEFAULT 'voucher',
      profile TEXT NOT NULL DEFAULT 'default', nama_paket TEXT DEFAULT '', harga REAL NOT NULL DEFAULT 0,
      durasi TEXT DEFAULT '', status TEXT NOT NULL DEFAULT 'aktif' CHECK(status IN ('aktif','nonaktif')),
      sync_status TEXT NOT NULL DEFAULT 'synced',
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL, created_at TEXT DEFAULT (datetime('now','localtime'))
    )`,
    `CREATE INDEX IF NOT EXISTS idx_customers_status ON customers(status)`,
    `CREATE INDEX IF NOT EXISTS idx_invoices_customer ON invoices(customer_id)`,
    `CREATE INDEX IF NOT EXISTS idx_invoices_periode ON invoices(periode_bulan)`,
    `CREATE INDEX IF NOT EXISTS idx_wa_queue_status ON wa_queue(status, scheduled_at)`,
    // Outbox sinkronisasi DB<->MikroTik (retry oleh cron sync_jobs).
    `CREATE TABLE IF NOT EXISTS sync_jobs (
      id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, payload TEXT NOT NULL DEFAULT '{}',
      dedup_key TEXT, customer_id INTEGER, router_id INTEGER,
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','done','failed')),
      attempts INTEGER NOT NULL DEFAULT 0, last_error TEXT NOT NULL DEFAULT '',
      next_attempt_at TEXT, created_at TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL DEFAULT ''
    )`,
    `CREATE INDEX IF NOT EXISTS idx_sync_jobs_due ON sync_jobs(status, next_attempt_at)`,
    // Lease berbasis DB untuk cron & proses antrean WA (aman multi-instance
    // untuk job-job itu; lihat README soal batasan single-instance).
    `CREATE TABLE IF NOT EXISTS cron_leases (
      name TEXT PRIMARY KEY, token TEXT NOT NULL DEFAULT '', expires_at TEXT, acquired_at TEXT
    )`,
    `CREATE TABLE IF NOT EXISTS hotspot_batches (
      idempotency_key TEXT PRIMARY KEY, batch_id TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT ''
    )`,
  ];
  for (const s of stmts) await sqlite!.execute(s);
  // Kolom tambahan idempoten: "duplicate column" berarti kolom sudah ada
  // (normal), error lain diperingatkan — bukan ditelan diam.
  const addColumn = async (sql: string, what: string) => {
    await sqlite!.execute(sql).catch((e: any) => {
      if (!/duplicate column/i.test(String(e?.message || e))) {
        warnInit(what, e, 'Fitur terkait bisa gagal sampai kolom ini ada.');
      }
    });
  };
  await addColumn("ALTER TABLE users ADD COLUMN permissions TEXT NOT NULL DEFAULT ''", 'kolom users.permissions ditambahkan');
  await addColumn('ALTER TABLE users ADD COLUMN session_version INTEGER NOT NULL DEFAULT 0', 'kolom users.session_version ditambahkan');
  await addColumn('ALTER TABLE customers ADD COLUMN foto_rumah TEXT', 'kolom customers.foto_rumah ditambahkan');
  await addColumn("ALTER TABLE payments ADD COLUMN metode TEXT DEFAULT ''", 'kolom payments.metode ditambahkan');
  await addColumn("ALTER TABLE packages ADD COLUMN tipe TEXT NOT NULL DEFAULT 'pppoe'", 'kolom packages.tipe ditambahkan');
  await addColumn("ALTER TABLE packages ADD COLUMN durasi TEXT NOT NULL DEFAULT ''", 'kolom packages.durasi ditambahkan');
  await addColumn("ALTER TABLE hotspot_vouchers ADD COLUMN sync_status TEXT NOT NULL DEFAULT 'synced'", 'kolom hotspot_vouchers.sync_status ditambahkan');
  await addColumn('ALTER TABLE wa_queue ADD COLUMN invoice_id INTEGER', 'kolom wa_queue.invoice_id ditambahkan');
  await addColumn('ALTER TABLE wa_queue ADD COLUMN dedup_key TEXT', 'kolom wa_queue.dedup_key ditambahkan');
  // Index unik kritis di luar loop stmts dan toleran-gagal (pola
  // uq_payments_invoice): sebelumnya di dalam stmts sehingga duplikat
  // lama membuat init gagal total dan semua request error.
  await sqlite!.execute('CREATE UNIQUE INDEX IF NOT EXISTS uq_hotspot_router_username ON hotspot_vouchers(router_id, username)')
    .catch((e: any) => warnUniqueIndex('uq_hotspot_router_username', e, 'jaminan username voucher unik per router', 'SELECT router_id, username, COUNT(*) AS c FROM hotspot_vouchers GROUP BY router_id, username HAVING COUNT(*) > 1;'));
  await sqlite!.execute('CREATE UNIQUE INDEX IF NOT EXISTS uq_invoices_customer_periode ON invoices(customer_id, periode_bulan)')
    .catch((e: any) => warnUniqueIndex('uq_invoices_customer_periode', e, 'jaminan satu tagihan per pelanggan per periode', 'SELECT customer_id, periode_bulan, COUNT(*) AS c FROM invoices GROUP BY customer_id, periode_bulan HAVING COUNT(*) > 1;'));
  await sqlite!.execute('CREATE UNIQUE INDEX IF NOT EXISTS uq_wa_queue_dedup ON wa_queue(dedup_key)').catch((e: any) => {
    console.warn(`[init] PERINGATAN: index unik uq_wa_queue_dedup gagal dibuat (${e?.message || e}). Kemungkinan ada wa_queue.dedup_key duplikat lama, sehingga dedupe antrean WA TIDAK dijamin index. Periksa: SELECT dedup_key, COUNT(*) AS c FROM wa_queue WHERE dedup_key IS NOT NULL GROUP BY dedup_key HAVING COUNT(*) > 1; — backup dulu, bersihkan duplikat, lalu restart aplikasi.`);
  });
  // Satu baris payments per tagihan (pelunasan penuh; tidak ada pembayaran
  // parsial di aplikasi ini). Pagar terakhir anti pembayaran ganda di samping
  // transaksi kondisional di pay_invoice. Di luar loop stmts di atas dan
  // sengaja toleran-gagal: duplikat lama tidak boleh membuat init DB gagal
  // total, tapi kegagalannya tidak boleh diam — tanpa index ini jaminannya
  // hilang.
  await sqlite!.execute('CREATE UNIQUE INDEX IF NOT EXISTS uq_payments_invoice ON payments(invoice_id)').catch((e: any) => {
    console.warn(`[init] PERINGATAN: index unik uq_payments_invoice gagal dibuat (${e?.message || e}). Kemungkinan ada payments duplikat lama untuk invoice_id yang sama, sehingga perlindungan anti pembayaran ganda dari index TIDAK aktif (transaksi kondisional pay_invoice tetap berjalan). Periksa: SELECT invoice_id, COUNT(*) AS c FROM payments GROUP BY invoice_id HAVING COUNT(*) > 1; — backup dulu, hapus baris duplikat yang salah (sisakan satu yang benar per tagihan), lalu restart aplikasi agar index dibuat.`);
  });

  // Username PPPoE unik (case-insensitive, abaikan kosong), toleran-gagal
  // seperti uq_payments_invoice di atas. Lihat catatan nomor WA di jalur
  // Postgres: tanpa kolom ternormalisasi, index WA tidak dibuat.
  await sqlite!.execute("CREATE UNIQUE INDEX IF NOT EXISTS uq_customers_pppoe_username ON customers(lower(pppoe_username)) WHERE pppoe_username IS NOT NULL AND pppoe_username <> ''").catch((e: any) => {
    console.warn(`[init] PERINGATAN: index unik uq_customers_pppoe_username gagal dibuat (${e?.message || e}). Kemungkinan ada pppoe_username duplikat lama, sehingga jaminan username PPPoE unik TIDAK aktif (cek aplikasi tetap berjalan, tapi bisa ditembus konkuren). Periksa: SELECT lower(pppoe_username) AS u, COUNT(*) AS c FROM customers WHERE pppoe_username IS NOT NULL AND pppoe_username <> '' GROUP BY lower(pppoe_username) HAVING COUNT(*) > 1; — backup dulu, perbaiki username duplikat, lalu restart aplikasi agar index dibuat.`);
  });

  await seedAdminIfEmpty();
  for (const [k, v] of Object.entries(defaultSettings)) {
    await queryExec('INSERT OR IGNORE INTO settings (kunci,nilai) VALUES (?,?)', [k, v], true);
  }
}

export async function ensureDb() {
  if (inited) return;
  if (!initPromise) {
    initPromise = initDb().then(() => { inited = true; }).catch((e) => { initPromise = null; throw e; });
  }
  await initPromise;
}
