// Uji validasi S4: periode/tanggal round-trip, rupiah integer, password
// PPPoE default sama username (keputusan pemilik), username otomatis
// format YYYYMMDDHHMMSS, dan index unik pppoe_username
// case-insensitive yang toleran terhadap duplikat lama (DB dummy libsql).
// Jalankan: node scripts/test-validation-s4.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createClient } from '@libsql/client';

const repo = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const v = await import(pathToFileURL(path.join(repo, 'lib/server/validate.ts')).href);

// Periode: bulan 01-12 saja.
assert.equal(v.isValidPeriode('2026-12'), true);
assert.equal(v.isValidPeriode('2026-01'), true);
assert.equal(v.isValidPeriode('2026-99'), false);
assert.equal(v.isValidPeriode('2026-00'), false);
assert.equal(v.isValidPeriode('2026-13'), false);
assert.equal(v.isValidPeriode('26-12'), false);
assert.equal(v.isValidPeriode('1999-12'), false);

// Tanggal round-trip: tanggal mustahil ditolak, kabisat benar.
assert.equal(v.isValidDateString('2026-02-28'), true);
assert.equal(v.isValidDateString('2026-02-31'), false);
assert.equal(v.isValidDateString('2024-02-29'), true);
assert.equal(v.isValidDateString('2026-02-29'), false);
assert.equal(v.isValidDateString('2026-04-31'), false);
assert.equal(v.isValidDateString('2026-13-01'), false);
assert.equal(v.isValidDateString('31-12-2026'), false);

// Rupiah integer >= 0.
assert.equal(v.isRupiahInteger(0), true);
assert.equal(v.isRupiahInteger(150000), true);
assert.equal(v.isRupiahInteger(-1), false);
assert.equal(v.isRupiahInteger(150000.5), false);
assert.equal(v.isRupiahInteger('abc'), false);
console.log('OK: periode/tanggal/rupiah validasi benar.');

// Keputusan pemilik (2026-12-24): password PPPoE yang baru dibuat SAMA
// dengan username; username otomatis format YYYYMMDDHHMMSS Asia/Jakarta.
const syncSrc = fs.readFileSync(path.join(repo, 'lib/server/sync.ts'), 'utf8');
assert.ok(syncSrc.includes('appliedPassword = passwordPlain || username'),
  'password default secret baru sama dengan username');
assert.ok(!syncSrc.includes('randomPppoePassword'),
  'tidak ada lagi password PPPoE acak');
const custSrc = fs.readFileSync(path.join(repo, 'app/api/customers/route.ts'), 'utf8');
assert.ok(custSrc.includes('pppoeUsernameJakarta'),
  'username otomatis memakai format YYYYMMDDHHMMSS');
assert.ok(!custSrc.includes('Date.now().toString()'),
  'username otomatis bukan lagi epoch milidetik');
const time = await import(pathToFileURL(path.join(repo, 'lib/server/time.ts')).href);
const autoUser = time.pppoeUsernameJakarta();
assert.match(autoUser, /^\d{14}$/, 'username otomatis 14 digit YYYYMMDDHHMMSS');
const y = Number(autoUser.slice(0, 4));
assert.ok(y >= 2026 && y <= 2100, 'tahun username otomatis wajar');
assert.ok(Number(autoUser.slice(4, 6)) >= 1 && Number(autoUser.slice(4, 6)) <= 12, 'bulan valid');
assert.ok(Number(autoUser.slice(6, 8)) >= 1 && Number(autoUser.slice(6, 8)) <= 31, 'tanggal valid');
assert.ok(Number(autoUser.slice(8, 10)) <= 23 && Number(autoUser.slice(10, 12)) <= 59
  && Number(autoUser.slice(12, 14)) <= 59, 'jam/menit/detik valid');
// Geser 1 detik (pengaman tabrakan) tetap format sama dan berbeda.
assert.notEqual(time.pppoeUsernameJakarta(1000), time.pppoeUsernameJakarta(0));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gobill-s4-test-'));
console.log('OK: password PPPoE default sama username, username otomatis YYYYMMDDHHMMSS.');

// Index unik pppoe_username (SQL yang sama dengan lib/server/db.ts):
// menolak duplikat case-insensitive, mengabaikan kosong/null, dan
// pembuatan index pada data duplikat lama gagal tertangkap (toleran),
// bukan membuat DB tidak bisa dipakai.
const dbSrc = fs.readFileSync(path.join(repo, 'lib/server/db.ts'), 'utf8');
const idxSql = "CREATE UNIQUE INDEX IF NOT EXISTS uq_customers_pppoe_username ON customers(lower(pppoe_username)) WHERE pppoe_username IS NOT NULL AND pppoe_username <> ''";
assert.ok(dbSrc.includes(idxSql), 'index unik pppoe ada di db.ts');

const db = createClient({ url: 'file:' + path.join(tmp, 'dummy.sqlite') });
await db.execute('CREATE TABLE customers (id INTEGER PRIMARY KEY, pppoe_username TEXT)');
await db.execute(idxSql);
await db.execute("INSERT INTO customers (pppoe_username) VALUES ('Budi01')");
await assert.rejects(
  db.execute("INSERT INTO customers (pppoe_username) VALUES ('budi01')"),
  /UNIQUE/i, 'duplikat case-insensitive ditolak index');
await db.execute("INSERT INTO customers (pppoe_username) VALUES (''), (NULL), ('')");
console.log('OK: index unik pppoe_username case-insensitive, kosong diabaikan.');

const db2 = createClient({ url: 'file:' + path.join(tmp, 'dummy2.sqlite') });
await db2.execute('CREATE TABLE customers (id INTEGER PRIMARY KEY, pppoe_username TEXT)');
await db2.execute("INSERT INTO customers (pppoe_username) VALUES ('lama01'), ('LAMA01')");
let warned = false;
await db2.execute(idxSql).catch(() => { warned = true; });
assert.equal(warned, true, 'duplikat lama: pembuatan index gagal tertangkap untuk diperingatkan');
const rows = await db2.execute('SELECT COUNT(*) AS c FROM customers');
assert.equal(Number(rows.rows[0].c), 2, 'DB tetap usable setelah index gagal');
console.log('OK: duplikat lama tidak membuat init crash (gagal tertangkap).');

console.log('Semua uji validasi S4 lolos.');
