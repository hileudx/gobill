// @ts-nocheck
const BULAN_ID = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

// Parse tanggal/waktu dari string DB/API apa adanya ("2026-12-28",
// "2026-12-28 23:59:59", ISO "2026-12-28T17:50:12...") TANPA konversi
// timezone, supaya hari/jam yang tampil sama persis dengan yang tersimpan
// (perilaku lama menampilkan string mentahnya). Mengembalikan null bila
// formatnya tidak dikenal.
function parseTanggalMentah(value: any) {
  const s = String(value ?? '').trim();
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?/);
  if (!m) return null;
  const [, tahun, bulan, hari, jam, menit] = m;
  const bln = Number(bulan);
  const tgl = Number(hari);
  if (bln < 1 || bln > 12 || tgl < 1 || tgl > 31) return null;
  if (jam !== undefined && (Number(jam) > 23 || Number(menit) > 59)) return null;
  return { tahun, bulan: BULAN_ID[bln - 1], hari: tgl, jam, menit };
}

// "2026-12-28 23:59:59" -> "28 Des 2026" (jam/detik dibuang; cocok untuk
// jatuh tempo). Nilai kosong -> fallback; format tak dikenal dikembalikan
// apa adanya supaya tidak menyembunyikan data.
export function formatTanggal(value: any, fallback = '-') {
  if (value === null || value === undefined || String(value).trim() === '') return fallback;
  const p = parseTanggalMentah(value);
  if (!p) return String(value);
  return `${p.hari} ${p.bulan} ${p.tahun}`;
}

// "2026-12-23 17:50:12" -> "23 Des 2026, 17.50" (tanpa detik). Bila string
// hanya berisi tanggal, tampil tanggalnya saja.
export function formatTanggalWaktu(value: any, fallback = '-') {
  if (value === null || value === undefined || String(value).trim() === '') return fallback;
  const p = parseTanggalMentah(value);
  if (!p) return String(value);
  const tanggal = `${p.hari} ${p.bulan} ${p.tahun}`;
  return p.jam === undefined ? tanggal : `${tanggal}, ${p.jam}.${p.menit}`;
}
export function rupiah(n: any) {
  return 'Rp ' + Number(n || 0).toLocaleString('id-ID');
}
export function waNormalizePhone(raw: any) {
  let d = String(raw || '').replace(/\D+/g, '');
  if (d.startsWith('0')) d = '62' + d.slice(1);
  if (d.length < 9 || d.length > 16) return '';
  return d;
}
export function nowLocal() {
  const d = new Date(); const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}
export function todayLocal() {
  const d = new Date(); const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
export function monthLocal() {
  const d = new Date(); const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}
