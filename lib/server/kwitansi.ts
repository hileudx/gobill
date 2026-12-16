// @ts-nocheck
import 'server-only';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { getSetting } from './db';
import { rupiah } from './helpers';
import { USE_R2, putFileR2, r2PublicUrl } from './storage';

// Port dari legacy_php/config/wa.php wa_kwitansi_image(): render PNG kwitansi via SVG + sharp (bukan GD).
// Tujuan: gambar bisa diunduh GOWA dari URL publik (wa_public_base), lalu dikirim via POST /send/image.

const KATA = ['', 'satu', 'dua', 'tiga', 'empat', 'lima', 'enam', 'tujuh', 'delapan', 'sembilan', 'sebelas'];

function terbilang(n) {
  n = Math.floor(Math.abs(Number(n) || 0));
  if (n < 12) return KATA[n] || '';
  if (n < 20) return terbilang(n - 10) + ' belas';
  if (n < 100) return terbilang(Math.floor(n / 10)) + ' puluh' + (n % 10 ? ' ' + terbilang(n % 10) : '');
  if (n < 200) return 'seratus' + (n % 100 ? ' ' + terbilang(n % 100) : '');
  if (n < 1000) return terbilang(Math.floor(n / 100)) + ' ratus' + (n % 100 ? ' ' + terbilang(n % 100) : '');
  if (n < 2000) return 'seribu' + (n % 1000 ? ' ' + terbilang(n % 1000) : '');
  if (n < 1000000) return terbilang(Math.floor(n / 1000)) + ' ribu' + (n % 1000 ? ' ' + terbilang(n % 1000) : '');
  if (n < 1000000000) return terbilang(Math.floor(n / 1000000)) + ' juta' + (n % 1000000 ? ' ' + terbilang(n % 1000000) : '');
  return terbilang(Math.floor(n / 1000000000)) + ' milyar' + (n % 1000000000 ? ' ' + terbilang(n % 1000000000) : '');
}

function esc(s) {
  return String(s ?? '-')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// Bungkus teks kasar per karakter agar muat kolom nilai (~460px @15px)
function wrapText(text, maxChars = 52) {
  const words = String(text ?? '').split(/\s+/).filter(Boolean);
  if (!words.length) return ['-'];
  const lines = [];
  let cur = '';
  for (const w of words) {
    const next = cur ? cur + ' ' + w : w;
    if (next.length > maxChars && cur) { lines.push(cur); cur = w; }
    else cur = next;
  }
  if (cur) lines.push(cur);
  return lines.length ? lines : ['-'];
}

export async function renderKwitansiImage(data) {
  const publicBase = String(await getSetting('wa_public_base', '') || '').trim().replace(/\/+$/, '');
  if (!publicBase) return { ok: false, message: 'URL publik aplikasi (wa_public_base) belum diisi.' };

  const nomor = String(data.nomor || 'x');
  const tanggal = String(data.tanggal_lunas || '-');
  const nama = String(data.nama || '-');
  const periode = String(data.periode || '-');
  const nominalNum = Number(data.nominal || 0);
  const nominal = rupiah(nominalNum);
  const terbilangTxt = (terbilang(nominalNum) + ' rupiah').trim();
  const admin = String(data.admin || '-');

  const rows = [
    ['No. Kwitansi', nomor, true],
    ['Tanggal', tanggal, false],
    ['Diterima dari', nama, true],
    ['Periode', periode, false],
    ['Jumlah', nominal, true],
    ['Terbilang', terbilangTxt, false],
    ['Petugas', admin, false],
  ];
  const expanded = [];
  for (const [label, val, bold] of rows) {
    const lines = wrapText(val, 54);
    lines.forEach((line, i) => expanded.push({ label: i === 0 ? label : '', val: line, bold }));
  }

  const W = 800;
  const headerH = 140;
  const rowH = 34;
  const H = headerH + 70 + expanded.length * rowH + 170;

  let y = headerH + 60;
  let body = `<rect x="0" y="0" width="${W}" height="90" fill="#000"/>`;
  body += `<text x="${Math.round((W - 360) / 2)}" y="135" font-family="DejaVu Sans, sans-serif" font-size="22" font-weight="bold" fill="#000">KWITANSI PEMBAYARAN</text>`;
  for (const r of expanded) {
    if (r.label) body += `<text x="40" y="${y}" font-family="DejaVu Sans, sans-serif" font-size="15" fill="#5a5a5a">${esc(r.label)}</text>`;
    body += `<text x="230" y="${y}" font-family="DejaVu Sans, sans-serif" font-size="15" ${r.bold ? 'font-weight="bold"' : ''} fill="#000">${esc(r.val)}</text>`;
    y += rowH;
  }
  body += `<text x="60" y="${y + 30}" font-family="DejaVu Sans, sans-serif" font-size="15" fill="#000">Penerima,</text>`;
  body += `<text x="60" y="${y + 110}" font-family="DejaVu Sans, sans-serif" font-size="15" fill="#000">(${esc(admin)})</text>`;
  body += `<g transform="translate(${W - 270} ${y - 10}) rotate(8 110 40)"><rect x="0" y="0" width="220" height="80" fill="#fff" stroke="#c81e1e" stroke-width="3"/><rect x="4" y="4" width="212" height="72" fill="none" stroke="#c81e1e" stroke-width="2"/><text x="110" y="55" text-anchor="middle" font-family="DejaVu Sans, sans-serif" font-size="30" font-weight="bold" fill="#c81e1e">LUNAS</text></g>`;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect width="100%" height="100%" fill="#ffffff"/>${body}</svg>`;
  const png = await sharp(Buffer.from(svg)).png().toBuffer();

  const file = 'kwitansi-' + nomor.replace(/[^A-Za-z0-9-]+/g, '-') + '.png';
  // next start (production) tidak menyajikan file baru di public/ runtime — route /assets/img/[filename]
  // membaca data/uploads (+ R2), jadi simpan/di-serve dari sana. shortcut: tambah route khusus bila perlu subfolder.
  if (USE_R2) {
    const key = 'kwitansi/' + file;
    try { await putFileR2(key, png, 'image/png'); } catch {}
    const pub = r2PublicUrl(key);
    if (pub) return { ok: true, file, url: pub };
  }
  const dir = path.join(process.cwd(), 'data', 'uploads');
  await fs.promises.mkdir(dir, { recursive: true });
  await fs.promises.writeFile(path.join(dir, file), png);
  // ?v= epoch: CDN/proxy cache file lama (Cache-Control immutable di route aset) — tanpa ini GOWA bisa mengambil PNG usang.
  return { ok: true, file, url: publicBase + '/assets/img/' + file + '?v=' + Date.now() };
}
