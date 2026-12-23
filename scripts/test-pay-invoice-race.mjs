// Smoke test logika pembayaran kondisional pay_invoice (temuan audit K4).
//
// Mensimulasikan persis urutan statement di app/api/pay_invoice/route.ts
// (SQL disalin apa adanya) di dalam transaksi tulis (BEGIN IMMEDIATE, sama
// seperti transaction('write') libsql yang dipakai txRun untuk SQLite/Turso),
// termasuk retry saat busy/locked dan index unik uq_payments_invoice.
//
// Jalankan: node scripts/test-pay-invoice-race.mjs
// Memakai node:sqlite (Node >= 22.5) dan DB sementara di folder temp OS —
// tidak pernah menyentuh DB nyata / env aplikasi. Exit 1 bila ada asersi gagal.
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gobill-pay-test-'));
const dbPath = path.join(dir, 'test.sqlite');

function open() {
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA busy_timeout = 0');
  return db;
}

function schema(db, { uniqueIndex = true } = {}) {
  db.exec(`
    CREATE TABLE customers (id INTEGER PRIMARY KEY, nama_pelanggan TEXT, whatsapp TEXT,
      pppoe_username TEXT, router_id INTEGER, package_id INTEGER, status TEXT NOT NULL DEFAULT 'aktif');
    CREATE TABLE invoices (id INTEGER PRIMARY KEY, nomor_tagihan TEXT NOT NULL UNIQUE,
      customer_id INTEGER NOT NULL, periode_bulan TEXT NOT NULL, total_tagihan REAL NOT NULL DEFAULT 0,
      tanggal_dibuat TEXT, batas_bayar TEXT, tanggal_lunas TEXT, status TEXT NOT NULL DEFAULT 'unpaid');
    CREATE TABLE payments (id INTEGER PRIMARY KEY, invoice_id INTEGER NOT NULL,
      nominal_bayar REAL NOT NULL DEFAULT 0, tanggal_bayar TEXT, diproses_oleh INTEGER,
      keterangan TEXT, metode TEXT DEFAULT '');
  `);
  if (uniqueIndex) db.exec('CREATE UNIQUE INDEX uq_payments_invoice ON payments(invoice_id)');
}

// Salinan logika transaksi route (varian SQLite/Turso, tanpa FOR UPDATE):
// cek status di dalam tx -> update kondisional -> insert hanya bila update
// mengubah baris -> hitung ulang tunggakan lain -> aktifkan bila bersih.
function payOnce(db, id, method = 'tunai', adminId = 1) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const inv = db.prepare('SELECT i.*,c.nama_pelanggan,c.whatsapp,c.pppoe_username,c.router_id,c.package_id FROM invoices i JOIN customers c ON c.id=i.customer_id WHERE i.id=?').get(id);
    if (!inv) { db.exec('COMMIT'); return { notFound: true }; }
    if (['paid', 'lunas'].includes(String(inv.status))) { db.exec('COMMIT'); return { alreadyPaid: true }; }
    const upd = db.prepare("UPDATE invoices SET status='paid',tanggal_lunas=datetime('now','localtime') WHERE id=? AND status NOT IN ('paid','lunas')").run(id);
    if (Number(upd.changes) === 0) { db.exec('COMMIT'); return { alreadyPaid: true }; }
    db.prepare("INSERT INTO payments (invoice_id,nominal_bayar,tanggal_bayar,diproses_oleh,keterangan,metode) VALUES (?,?,datetime('now','localtime'),?,'Pelunasan via admin',?)")
      .run(id, Number(inv.total_tagihan || 0), adminId, method);
    const other = db.prepare("SELECT COUNT(*) as c FROM invoices WHERE customer_id=? AND id<>? AND status NOT IN ('paid','lunas')").get(inv.customer_id, id);
    const otherUnpaid = Number(other?.c || 0);
    if (otherUnpaid === 0) db.prepare('UPDATE customers SET status=? WHERE id=?').run('aktif', inv.customer_id);
    db.exec('COMMIT');
    return { invoice: inv, otherUnpaid };
  } catch (e) {
    try { db.exec('ROLLBACK'); } catch {}
    throw e;
  }
}

// Sama seperti route: busy/locked/deadlock -> ulangi transaksi dari awal.
function pay(db, id, method, adminId) {
  for (let attempt = 1; ; attempt++) {
    try { return payOnce(db, id, method, adminId); }
    catch (e) {
      if (/busy|locked/i.test(String(e?.message || e)) && attempt < 5) continue;
      throw e;
    }
  }
}

const count = (db, sql, ...p) => Number(db.prepare(sql).get(...p).c);
let step = 0;
const ok = (name) => console.log(`ok ${++step} - ${name}`);

try {
  const a = open();
  schema(a);
  a.exec(`
    INSERT INTO customers (id,nama_pelanggan,status) VALUES (1,'Budi','isolir'),(2,'Sari','isolir');
    INSERT INTO invoices (id,nomor_tagihan,customer_id,periode_bulan,total_tagihan,status) VALUES
      (1,'INV-1',1,'2026-12',150000,'unpaid'),
      (2,'INV-2',1,'2026-11',150000,'unpaid'),
      (3,'INV-3',2,'2026-12',200000,'unpaid');
  `);

  // 1) Pelunasan pertama: insert 1 payment, tunggakan lain masih 1, tetap isolir.
  const r1 = pay(a, 1);
  assert.equal(r1.otherUnpaid, 1);
  assert.equal(count(a, 'SELECT COUNT(*) c FROM payments WHERE invoice_id=?', 1), 1);
  assert.equal(a.prepare('SELECT status FROM customers WHERE id=1').get().status, 'isolir');
  ok('bayar tagihan 1: 1 payment, otherUnpaid=1 (dihitung di dalam tx), pelanggan tetap isolir');

  // 2) Double-click / retry berurutan untuk tagihan yang sama: tanpa insert baru.
  const r2 = pay(a, 1, 'transfer', 2);
  assert.equal(r2.alreadyPaid, true);
  assert.equal(count(a, 'SELECT COUNT(*) c FROM payments WHERE invoice_id=?', 1), 1);
  ok('bayar ulang tagihan 1: alreadyPaid, payments tetap 1 baris');

  // 3) Konkuren sederhana, dua koneksi: A memegang transaksi tulis dan sudah
  //    meng-update+insert tapi belum commit; B (admin kedua) mencoba membayar
  //    tagihan 3 yang sama dan harus kena locked, bukan ikut meng-insert.
  const b = open();
  a.exec('BEGIN IMMEDIATE');
  const invA = a.prepare('SELECT i.*,c.nama_pelanggan,c.whatsapp,c.pppoe_username,c.router_id,c.package_id FROM invoices i JOIN customers c ON c.id=i.customer_id WHERE i.id=?').get(3);
  assert.equal(invA.status, 'unpaid');
  assert.equal(Number(a.prepare("UPDATE invoices SET status='paid',tanggal_lunas=datetime('now','localtime') WHERE id=? AND status NOT IN ('paid','lunas')").run(3).changes), 1);
  a.prepare("INSERT INTO payments (invoice_id,nominal_bayar,tanggal_bayar,diproses_oleh,keterangan,metode) VALUES (?,?,datetime('now','localtime'),?,'Pelunasan via admin',?)")
    .run(3, Number(invA.total_tagihan || 0), 1, 'qris');
  assert.throws(() => payOnce(b, 3, 'tunai', 2), /locked|busy/i);
  const otherA = a.prepare("SELECT COUNT(*) as c FROM invoices WHERE customer_id=? AND id<>? AND status NOT IN ('paid','lunas')").get(invA.customer_id, 3);
  assert.equal(Number(otherA.c), 0);
  a.prepare('UPDATE customers SET status=? WHERE id=?').run('aktif', invA.customer_id);
  a.exec('COMMIT');
  ok('konkuren: koneksi B kena locked selama A belum commit, tidak ada insert dari B');

  // 4) Setelah A commit, retry B melihat status paid dan berhenti tanpa insert.
  const rB = pay(b, 3, 'tunai', 2);
  assert.equal(rB.alreadyPaid, true);
  assert.equal(count(b, 'SELECT COUNT(*) c FROM payments WHERE invoice_id=?', 3), 1);
  assert.equal(b.prepare('SELECT metode FROM payments WHERE invoice_id=3').get().metode, 'qris');
  ok('retry B setelah commit A: alreadyPaid, payments tagihan 3 tetap 1 (metode qris milik A)');

  // 5) Lunasi tunggakan terakhir pelanggan 1: otherUnpaid=0, pelanggan aktif.
  const r3 = pay(a, 2);
  assert.equal(r3.otherUnpaid, 0);
  assert.equal(a.prepare('SELECT status FROM customers WHERE id=1').get().status, 'aktif');
  assert.equal(count(a, 'SELECT COUNT(*) c FROM payments'), 3);
  ok('bayar tagihan 2 (terakhir): otherUnpaid=0, pelanggan aktif, total payments=3');

  // 6) Pagar terakhir: insert duplikat langsung ditolak index unik.
  assert.throws(
    () => a.prepare("INSERT INTO payments (invoice_id,nominal_bayar) VALUES (1,150000)").run(),
    /UNIQUE/i,
  );
  ok('index unik uq_payments_invoice menolak insert duplikat langsung');
  a.close(); b.close();

  // 7) Data duplikat lama: pembuatan index unik gagal, tapi harus bisa
  //    ditangkap (init DB toleran-gagal + peringatan) dan DB tetap bisa dipakai.
  const legacyPath = path.join(dir, 'legacy.sqlite');
  const legacy = new DatabaseSync(legacyPath);
  schema(legacy, { uniqueIndex: false });
  legacy.exec(`
    INSERT INTO customers (id,nama_pelanggan,status) VALUES (1,'Lama','aktif');
    INSERT INTO invoices (id,nomor_tagihan,customer_id,periode_bulan,total_tagihan,status)
      VALUES (1,'INV-L',1,'2026-10',100000,'paid');
    INSERT INTO payments (invoice_id,nominal_bayar) VALUES (1,100000),(1,100000);
  `);
  let indexError = null;
  try { legacy.exec('CREATE UNIQUE INDEX uq_payments_invoice ON payments(invoice_id)'); }
  catch (e) { indexError = e; }
  assert.ok(indexError, 'index unik harus gagal pada data duplikat');
  assert.equal(count(legacy, 'SELECT COUNT(*) c FROM payments'), 2, 'DB lama tetap bisa dibaca setelah index gagal');
  ok(`duplikat lama: CREATE UNIQUE INDEX gagal tertangkap ("${indexError.message}"), DB tetap usable`);
  legacy.close();

  console.log(`\nPASS: ${step}/${step} pemeriksaan lolos`);
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
