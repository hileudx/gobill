// Uji logika murni WA (temuan T7): renderer template bersama mendukung
// {{nama}} dan {nama} dengan hasil sama, dan dedup_key unik +
// ON CONFLICT DO NOTHING mencegah antrean dobel. Renderer diambil dari
// lib/server/wa.ts asli; dedupe disimulasikan di SQLite sementara
// (node:sqlite) dengan skema/index yang sama seperti lib/server/db.ts.
//
// Jalankan: node scripts/test-wa-render-dedupe.mjs
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const repo = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const src = fs.readFileSync(path.join(repo, 'lib/server/wa.ts'), 'utf8');
const start = src.indexOf('export function renderTemplate');
assert.ok(start >= 0, 'renderTemplate tidak ditemukan di wa.ts');
const end = src.indexOf('\n}\n', start);
const fnSrc = src.slice(start, end + 3)
  .replace('export function renderTemplate', 'function renderTemplate')
  .replace('(template: string, values: Record<string, any>): string', '(template, values)');
const renderTemplate = new Function(`${fnSrc}; return renderTemplate;`)();

const values = { nama: 'Budi', periode: '2026-12', nominal: 'Rp 150.000', nomor: 'INV-1', ppp: 'budi01' };
const single = renderTemplate('Halo {nama}, tagihan {periode} sebesar {nominal} (No: {nomor}). ID: {ppp}', values);
const double = renderTemplate('Halo {{nama}}, tagihan {{ periode }} sebesar {{nominal}} (No: {{nomor}}). ID: {{ppp}}', values);
assert.equal(single, 'Halo Budi, tagihan 2026-12 sebesar Rp 150.000 (No: INV-1). ID: budi01');
assert.equal(double, single, '{{nama}} dan {nama} harus menghasilkan teks sama');
assert.equal(renderTemplate('Halo {tidak_ada}', values), 'Halo ', 'placeholder tak dikenal menjadi kosong');
console.log('OK: renderer {{nama}}/{nama} konsisten.');

// Dedupe antrean: index unik dedup_key + ON CONFLICT DO NOTHING.
const db = new DatabaseSync(':memory:');
db.exec(`
  CREATE TABLE wa_queue (
    id INTEGER PRIMARY KEY AUTOINCREMENT, customer_id INTEGER, invoice_id INTEGER,
    tipe TEXT, target TEXT, pesan TEXT, dedup_key TEXT,
    status TEXT NOT NULL DEFAULT 'pending'
  );
  CREATE UNIQUE INDEX uq_wa_queue_dedup ON wa_queue(dedup_key);
`);
const insert = db.prepare(
  "INSERT INTO wa_queue (customer_id, invoice_id, tipe, target, pesan, dedup_key, status) VALUES (?,?,?,?,?,?,'pending') ON CONFLICT DO NOTHING",
);
const first = insert.run(1, 10, 'tagihan', '62812', 'Halo', 'tagihan:10:2026-12-24');
const second = insert.run(1, 10, 'tagihan', '62812', 'Halo', 'tagihan:10:2026-12-24');
const nextDay = insert.run(1, 10, 'tagihan', '62812', 'Halo', 'tagihan:10:2026-12-25');
const noKey1 = insert.run(1, null, 'manual', '62812', 'Halo', null);
const noKey2 = insert.run(1, null, 'manual', '62812', 'Halo', null);
assert.equal(Number(first.changes), 1);
assert.equal(Number(second.changes), 0, 'dedup_key sama harus ditolak diam-diam');
assert.equal(Number(nextDay.changes), 1, 'jendela hari berikutnya boleh antre lagi');
assert.equal(Number(noKey1.changes) + Number(noKey2.changes), 2, 'tanpa dedup_key tidak didedupe');
const count = db.prepare('SELECT COUNT(*) AS c FROM wa_queue').get();
assert.equal(Number(count.c), 4);
console.log('OK: dedup_key unik mencegah antrean WA dobel.');
