// Uji inisialisasi DB S5 pada SQLite dummy (direktori sementara, bukan
// data produksi): PRAGMA foreign_keys aktif (referensi menggantung
// ditolak, cascade jalan), index unik kritis terbentuk, dan tidak ada
// catch diam untuk index unik kritis / cek skema Postgres ada.
// Jalankan: node scripts/test-db-init-s5.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { createClient } from '@libsql/client';

const repo = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gobill-s5-test-'));
process.env.GOBILL_FORCE_SQLITE = '1';
process.env.GOBILL_DATA_DIR = tmp;
delete process.env.TURSO_DATABASE_URL;
delete process.env.DATABASE_URL;
delete process.env.SUPABASE_DB_URL;
delete process.env.ADMIN_PASSWORD;

const db = await import(pathToFileURL(path.join(repo, 'lib/server/db.ts')).href);
await db.ensureDb();

// FK aktif: pelanggan dengan package_id menggantung ditolak engine.
await assert.rejects(
  db.queryExec(
    "INSERT INTO customers (nama_pelanggan, package_id, status) VALUES ('Yatim', 99999, 'aktif')"),
  /FOREIGN KEY/i, 'referensi package_id menggantung harus ditolak FK');
console.log('OK: foreign_keys aktif, referensi menggantung ditolak.');

// Cascade: hapus pelanggan menghapus tagihan + pembayarannya.
const pkg = await db.queryExec(
  "INSERT INTO packages (nama_paket, harga, tipe) VALUES ('Paket Uji', 100000, 'pppoe')");
const cust = await db.queryExec(
  "INSERT INTO customers (nama_pelanggan, package_id, pppoe_username, status) VALUES ('Uji', ?, 'uji01', 'aktif')",
  [pkg.lastInsertId]);
const inv = await db.queryExec(
  "INSERT INTO invoices (nomor_tagihan, customer_id, periode_bulan, total_tagihan, status) VALUES ('INV-UJI-1', ?, '2026-12', 100000, 'paid')",
  [cust.lastInsertId]);
await db.queryExec(
  'INSERT INTO payments (invoice_id, nominal_bayar) VALUES (?, 100000)', [inv.lastInsertId]);
await db.queryExec('DELETE FROM customers WHERE id=?', [cust.lastInsertId]);
assert.equal(Number((await db.queryOne('SELECT COUNT(*) AS c FROM invoices')).c), 0);
assert.equal(Number((await db.queryOne('SELECT COUNT(*) AS c FROM payments')).c), 0);
console.log('OK: ON DELETE CASCADE pelanggan -> tagihan -> pembayaran jalan.');

// Index unik kritis terbentuk di DB dummy.
const idx = await db.queryAll(
  "SELECT name FROM sqlite_master WHERE type='index' AND name LIKE 'uq_%'");
const names = new Set(idx.map(r => String(r.name)));
for (const name of ['uq_invoices_customer_periode', 'uq_hotspot_router_username',
  'uq_payments_invoice', 'uq_wa_queue_dedup', 'uq_customers_pppoe_username']) {
  assert.ok(names.has(name), `index ${name} terbentuk`);
}
console.log('OK: index unik kritis terbentuk:', [...names].sort().join(', '));

// Sumber: tidak ada catch diam untuk DDL init; cek skema Postgres +
// pesan remediasi ada; PRAGMA foreign_keys eksplisit.
const src = fs.readFileSync(path.join(repo, 'lib/server/db.ts'), 'utf8');
assert.ok(src.includes("PRAGMA foreign_keys=ON"), 'PRAGMA foreign_keys eksplisit');
assert.ok(src.includes('information_schema.tables'), 'cek keberadaan tabel Postgres');
assert.ok(src.includes('Skema Postgres belum lengkap'), 'pesan remediasi skema Postgres');
const initSrc = src.slice(src.indexOf('async function initDb'));
assert.ok(!/\.catch\(\(\) => \{\}\)/.test(initSrc),
  'tidak ada catch diam di initDb (kegagalan DDL harus diperingatkan)');
console.log('OK: initDb tanpa catch diam; cek skema Postgres + remediasi ada.');
// Duplikat lama (tagihan pelanggan+periode sama): init TIDAK crash,
// index gagal dibuat dengan peringatan keras yang menyebut indexnya.
const tmp2 = fs.mkdtempSync(path.join(os.tmpdir(), 'gobill-s5-dup-'));
const seed = createClient({ url: 'file:' + path.join(tmp2, 'gobill.sqlite') });
await seed.execute(`CREATE TABLE invoices (
  id INTEGER PRIMARY KEY AUTOINCREMENT, nomor_tagihan TEXT NOT NULL UNIQUE,
  customer_id INTEGER NOT NULL, periode_bulan TEXT NOT NULL,
  total_tagihan REAL NOT NULL DEFAULT 0, tanggal_dibuat TEXT,
  batas_bayar TEXT, tanggal_lunas TEXT, status TEXT NOT NULL DEFAULT 'unpaid')`);
await seed.execute("INSERT INTO invoices (nomor_tagihan, customer_id, periode_bulan) VALUES ('A', 1, '2026-12'), ('B', 1, '2026-12')");
seed.close();
const child = spawnSync(process.execPath, ['--input-type=module', '-e', `
  const db = await import(${JSON.stringify(pathToFileURL(path.join(repo, 'lib/server/db.ts')).href)});
  await db.ensureDb();
  const c = await db.queryOne('SELECT COUNT(*) AS c FROM invoices');
  console.log('invoices=' + c.c);
`], {
  encoding: 'utf8',
  env: { ...process.env, GOBILL_FORCE_SQLITE: '1', GOBILL_DATA_DIR: tmp2 },
});
assert.equal(child.status, 0, 'init dengan duplikat lama tidak crash: ' + child.stderr);
assert.ok(child.stdout.includes('invoices=2'), 'data lama tetap terbaca');
assert.ok(child.stderr.includes('uq_invoices_customer_periode'),
  'peringatan keras menyebut index yang gagal: ' + child.stderr);
console.log('OK: duplikat lama -> init tetap jalan + peringatan uq_invoices_customer_periode.');

console.log('Semua uji init DB S5 lolos.');
