// Label tampilan Bahasa Indonesia untuk nilai status/tipe mentah dari API/DB.
// Nilai data tidak diubah — helper ini hanya untuk teks yang dilihat operator.

function norm(v: unknown): string {
  return String(v ?? '').trim().toLowerCase();
}

function fallback(v: unknown): string {
  const s = String(v ?? '').trim();
  if (!s || norm(s) === 'unknown') return 'Tidak diketahui';
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Status pengiriman WA (log & antrean): terkirim/gagal/pending/sending/... */
export function labelStatusWa(v: unknown): string {
  switch (norm(v)) {
    case 'terkirim':
    case 'sent':
    case 'success':
      return 'Terkirim';
    case 'gagal':
    case 'failed':
    case 'error':
      return 'Gagal';
    case 'pending':
    case 'queued':
    case 'antre':
      return 'Menunggu antrean';
    case 'sending':
      return 'Sedang dikirim';
    case '':
      return 'Gagal';
    default:
      return fallback(v);
  }
}

/** Tipe pesan WA: aktivasi/tagihan/kwitansi/reminder/tes. */
export function labelTipeWa(v: unknown): string {
  switch (norm(v)) {
    case 'aktivasi':
      return 'Aktivasi';
    case 'tagihan':
      return 'Tagihan';
    case 'kwitansi':
      return 'Kwitansi';
    case 'reminder':
      return 'Pengingat';
    case 'tes':
    case 'test':
      return 'Tes';
    case 'manual':
      return 'Manual';
    case '':
      return '-';
    default:
      return fallback(v);
  }
}

/** Status router MikroTik: online/offline/unknown. */
export function labelStatusRouter(v: unknown): string {
  switch (norm(v)) {
    case 'online':
      return 'Online';
    case 'offline':
      return 'Offline';
    case 'unknown':
    case '':
      return 'Belum dicek';
    default:
      return fallback(v);
  }
}

/** Metode pembayaran: tunai/transfer/qris/... */
export function labelMetode(v: unknown): string {
  switch (norm(v)) {
    case 'tunai':
    case 'cash':
      return 'Tunai';
    case 'transfer':
      return 'Transfer';
    case 'qris':
      return 'QRIS';
    case '':
      return '-';
    default:
      return fallback(v);
  }
}

/**
 * Pesan mentah dari gateway WA / jaringan (mis. "fetch failed") diterjemahkan
 * ke Bahasa Indonesia. Pesan lain yang sudah jelas dibiarkan apa adanya.
 */
export function labelPesanGateway(v: unknown): string {
  const s = String(v ?? '').trim();
  if (!s) return '';
  const lower = s.toLowerCase();
  if (lower.includes('fetch failed') || lower.includes('econnrefused') || lower.includes('enotfound') || lower.includes('network')) {
    return 'Gateway tidak dapat dihubungi. Periksa Base URL dan pastikan gateway berjalan.';
  }
  if (lower.includes('timeout') || lower.includes('timed out') || lower.includes('aborted') || lower.includes('etimedout')) {
    return 'Gateway tidak merespons (timeout). Periksa Base URL dan koneksi gateway.';
  }
  if (lower === 'unknown') return 'Status tidak diketahui.';
  return s;
}
