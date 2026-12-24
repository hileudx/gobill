// Validasi bersama jalur tulis (S4).

/** Periode tagihan 'YYYY-MM' dengan bulan 01-12 dan tahun wajar. */
export function isValidPeriode(periode: string): boolean {
  const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(periode);
  if (!m) return false;
  const year = Number(m[1]);
  return year >= 2000 && year <= 2100;
}

/**
 * Tanggal 'YYYY-MM-DD' yang benar-benar ada di kalender (round-trip):
 * '2026-02-31' ditolak, bukan digeser Date.parse menjadi 3 Maret.
 */
export function isValidDateString(value: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.toISOString().slice(0, 10) === value;
}

/**
 * Nominal rupiah integer >= 0. Kolom uang lama bertipe REAL tidak
 * dimigrasi (berisiko); validasi aplikasi di jalur tulis yang menjaga
 * tidak ada pecahan/negatif baru masuk.
 */
export function isRupiahInteger(value: unknown): boolean {
  const n = Number(value);
  return Number.isInteger(n) && n >= 0;
}
