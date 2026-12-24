// Helper ekspor CSV server-side.
// - BOM UTF-8 + CRLF supaya Excel (Windows) membaca karakter Indonesia rapi.
// - Escaping RFC 4180: sel berisi koma/kutip/baris baru dibungkus kutip,
//   kutip di dalam sel digandakan.
// - Anti formula injection: sel teks yang diawali = + - @ tab/CR diberi
//   prefix apostrof, supaya Excel tidak mengeksekusinya sebagai formula.
//   Sel angka (number) dibiarkan apa adanya agar tetap numerik di Excel.

export const CSV_MAX_ROWS = 10000;

export function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  let s = String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  if (/[",\r\n]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
  return s;
}

export function buildCsv(headers: string[], rows: unknown[][]): string {
  const lines = [headers.map(csvCell).join(',')];
  for (const row of rows) lines.push(row.map(csvCell).join(','));
  return '\uFEFF' + lines.join('\r\n') + '\r\n';
}

/** Tanggal hari ini Asia/Jakarta (YYYY-MM-DD) untuk nama file ekspor. */
export function csvDateSuffix(): string {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Jakarta' }).format(new Date());
}

export function csvResponse(filename: string, headers: string[], rows: unknown[][], truncated: boolean): Response {
  const bodyRows = truncated
    ? [...rows, [`Catatan: hasil filter melebihi batas ${CSV_MAX_ROWS.toLocaleString('id-ID')} baris — ekspor terpotong pada ${rows.length.toLocaleString('id-ID')} baris pertama. Persempit filter untuk mengambil sisanya.`]]
    : rows;
  return new Response(buildCsv(headers, bodyRows), {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Cache-Control': 'no-store',
      'X-CSV-Rows': String(rows.length),
      'X-CSV-Truncated': truncated ? '1' : '0',
    },
  });
}
