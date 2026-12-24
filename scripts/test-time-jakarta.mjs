// Uji zona bisnis Asia/Jakarta (S3): helper lib/server/time.ts menghasilkan
// string format lama yang benar walau timezone proses bukan WIB, dan tidak
// ada lagi keputusan tanggal/jam bisnis yang memakai localtime server/DB.
// Jalankan: node scripts/test-time-jakarta.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// Paksa timezone proses ke UTC: hasil helper tidak boleh ikut bergeser.
process.env.TZ = 'UTC';

const repo = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const time = await import(pathToFileURL(path.join(repo, 'lib/server/time.ts')).href);

assert.equal(time.BUSINESS_TIME_ZONE, 'Asia/Jakarta');
assert.match(time.nowJakarta(), /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
assert.match(time.todayJakarta(), /^\d{4}-\d{2}-\d{2}$/);
assert.match(time.monthJakarta(), /^\d{4}-\d{2}$/);
assert.match(time.timeJakartaHHMM(), /^([01]\d|2[0-3]):[0-5]\d$/);

// nowJakarta harus sama dengan jam dinding Jakarta saat ini (±2 detik),
// bukan jam UTC proses.
const jakartaNow = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
}).format(new Date());
const parse = (s) => Date.parse(s.replace(' ', 'T') + 'Z');
assert.ok(Math.abs(parse(time.nowJakarta()) - parse(jakartaNow)) <= 2000,
  `nowJakarta=${time.nowJakarta()} jakarta=${jakartaNow}`);
assert.equal(time.todayJakarta(), jakartaNow.slice(0, 10));
assert.equal(time.monthJakarta(), jakartaNow.slice(0, 7));

// +15 menit benar-benar 15 menit (bukan 15 hari seperti bug terjemahan
// Postgres lama), dihitung dari string dinding yang sama.
const diffMin = (parse(time.jakartaPlusMinutes(15)) - parse(time.nowJakarta())) / 60000;
assert.ok(diffMin >= 14 && diffMin <= 16, `selisih +15 menit = ${diffMin} menit`);
console.log('OK: helper waktu Asia/Jakarta benar di proses TZ=UTC.');

// Tidak ada pemakaian localtime/CURRENT_DATE untuk keputusan bisnis di
// app/lib selain default kolom di DDL SQLite (db.ts) dan komentar.
const offenders = [];
function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walk(full);
    else if (/\.(ts|tsx)$/.test(e.name)) {
      const src = fs.readFileSync(full, 'utf8');
      src.split('\n').forEach((line, i) => {
        const code = line.replace(/\/\/.*$/, '');
        if (/localtime|CURRENT_DATE/.test(code) && !full.endsWith('lib/server/db.ts')) {
          offenders.push(`${path.relative(repo, full)}:${i + 1}: ${line.trim()}`);
        }
      });
    }
  }
}
walk(path.join(repo, 'app'));
walk(path.join(repo, 'lib'));
assert.deepEqual(offenders, [], 'masih ada localtime/CURRENT_DATE:\n' + offenders.join('\n'));

// Bug terjemahan Postgres lama tidak kembali.
const dbSrc = fs.readFileSync(path.join(repo, 'lib/server/db.ts'), 'utf8')
  .split('\n').filter(l => !l.trim().startsWith('//')).join('\n');
assert.ok(!dbSrc.includes('(current_date + 15)'), 'date +15 minutes tidak boleh jadi +15 hari');
assert.ok(!dbSrc.includes('(($1)::int)'), "parameter '+N unit' tidak boleh meng-cast nama unit");
console.log('OK: tidak ada localtime/CURRENT_DATE bisnis; terjemahan Postgres +15 menit benar.');
console.log('Semua uji waktu Jakarta lolos.');
