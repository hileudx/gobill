#!/usr/bin/env node
// Smoke check: setiap rujukan /api/... di UI harus punya route file
// di app/api/**/route.ts. Menangkap regresi seperti endpoint data yang
// dipanggil halaman tetapi tidak pernah dibuat (404/405 saat runtime).
//
// Aturan pencocokan segmen path:
// - segmen literal harus cocok dengan segmen statis route. Literal yang
//   hanya tertangkap route dinamis [id] dianggap HILANG, karena itulah
//   pola regresinya (mis. /api/users/data tertangkap users/[id]).
// - segmen template (${...}) cocok dengan segmen dinamis [id] maupun
//   statis; [[...path]] menelan sisa segmen (termasuk nol).
// - query string dibuang; rujukan awalan yang berakhiran "/" (mis.
//   '/api/auth/' untuk startsWith) cukup membuktikan ada route di bawahnya.
//
// Pengecualian eksplisit: path literal yang memang sengaja dilayani
// route dinamis. Tambahkan di sini beserta alasannya bila suatu saat perlu.
const EXCEPTIONS = new Set([
  // (kosong)
]);

import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCAN_DIRS = ['src', 'components', 'lib/client'];
const CODE_EXT = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs']);

function walk(dir, out = []) {
  let entries;
  try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walk(full, out);
    else if (CODE_EXT.has(path.extname(e.name))) out.push(full);
  }
  return out;
}

// Daftar route: array segmen, mis. ['users','[id]'] untuk app/api/users/[id]/route.ts
function listRoutes() {
  const apiDir = path.join(root, 'app', 'api');
  const routes = [];
  (function rec(dir, segs) {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.isDirectory()) rec(path.join(dir, e.name), [...segs, e.name]);
      else if (e.name === 'route.ts' || e.name === 'route.js') routes.push(segs);
    }
  })(apiDir, []);
  return routes;
}

const isDynamic = (seg) => seg.startsWith('[') && seg.endsWith(']');
const isCatchAll = (seg) => seg.startsWith('[[...') && seg.endsWith(']]');
const isCatchAllRequired = (seg) => seg.startsWith('[...') && seg.endsWith(']');

// refSegs: { text, template } — template=true bila segmen mengandung ${...}
function routeMatches(routeSegs, refSegs) {
  let i = 0;
  for (; i < routeSegs.length; i++) {
    const r = routeSegs[i];
    if (isCatchAll(r)) return true; // menelan sisa, termasuk nol segmen
    if (isCatchAllRequired(r)) return refSegs.length - i >= 1;
    if (i >= refSegs.length) return false;
    const ref = refSegs[i];
    if (isDynamic(r)) {
      // Segmen dinamis hanya untuk nilai dinamis, bukan literal:
      // literal yang jatuh ke [id] adalah endpoint yang hilang.
      if (!ref.template) return false;
    } else if (ref.template) {
      // Nilai dinamis tidak bisa membuktikan segmen statis tertentu.
      return false;
    } else if (r !== ref.text) {
      return false;
    }
  }
  return i === refSegs.length;
}

function parseRef(raw) {
  let p = raw.split('?')[0].split('#')[0];
  const prefixOnly = p.endsWith('/') && p.length > '/api/'.length;
  p = p.replace(/\/+$/, '');
  const segs = p.split('/').filter(Boolean).slice(1); // buang 'api'
  return {
    path: p,
    prefixOnly,
    segs: segs.map((s) => ({ text: s, template: s.includes('${') })),
  };
}

const routes = listRoutes();
const refs = new Map(); // path -> Set(file)
const REF_RE = /\/api\/[A-Za-z0-9_./${}()?=+&%-]*/g;
for (const dir of SCAN_DIRS) {
  for (const file of walk(path.join(root, dir))) {
    const text = readFileSync(file, 'utf8');
    for (const m of text.matchAll(REF_RE)) {
      const raw = m[0].replace(/[).]+$/, '');
      if (raw === '/api' || raw === '/api/') continue;
      if (!refs.has(raw)) refs.set(raw, new Set());
      refs.get(raw).add(path.relative(root, file));
    }
  }
}

let failed = 0;
for (const [raw, files] of [...refs.entries()].sort()) {
  const ref = parseRef(raw);
  if (EXCEPTIONS.has(ref.path)) continue;
  const ok = ref.prefixOnly
    ? routes.some((r) => ref.segs.every((s, i) => r[i] === s.text))
    : routes.some((r) => routeMatches(r, ref.segs));
  if (!ok) {
    failed++;
    console.error(`HILANG  ${ref.path}  dirujuk oleh: ${[...files].join(', ')}`);
  }
}

console.log(
  `check-ui-endpoints: ${refs.size} rujukan /api unik, ${routes.length} route file, ${failed} hilang.`
);
if (failed) process.exit(1);
