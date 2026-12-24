// Zona bisnis tunggal GoBill: Asia/Jakarta (WIB), eksplisit di aplikasi.
//
// Semua keputusan berbasis tanggal/jam bisnis — jatuh tempo & auto-isolir,
// jadwal antrean WA, tanggal tagihan/pembayaran, last_check/last_seen —
// dihitung di sini dan dikirim ke DB sebagai parameter string, TIDAK
// memakai datetime('now','localtime')/date('now','localtime') yang
// bergantung timezone server/DB (server UTC akan bergeser 7 jam) dan yang
// terjemahan regex-nya ke Postgres pernah merusak modifier
// (mis. '+15 minutes' menjadi +15 hari).
//
// Format string yang dihasilkan sama persis dengan format tersimpan lama
// ('YYYY-MM-DD HH:MM:SS' / 'YYYY-MM-DD'), jadi data lama tetap terbaca dan
// perbandingan string tetap berlaku di SQLite/Turso/Postgres.

export const BUSINESS_TIME_ZONE = 'Asia/Jakarta';

const dateTimeFmt = new Intl.DateTimeFormat('sv-SE', {
  timeZone: BUSINESS_TIME_ZONE,
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
});
const dateFmt = new Intl.DateTimeFormat('sv-SE', {
  timeZone: BUSINESS_TIME_ZONE,
  year: 'numeric', month: '2-digit', day: '2-digit',
});
const timeFmt = new Intl.DateTimeFormat('en-GB', {
  timeZone: BUSINESS_TIME_ZONE,
  hour: '2-digit', minute: '2-digit', hour12: false,
});

/** Sekarang di Asia/Jakarta sebagai 'YYYY-MM-DD HH:MM:SS'. */
export function nowJakarta(offsetMs = 0): string {
  return dateTimeFmt.format(new Date(Date.now() + offsetMs));
}

/** N menit dari sekarang di Asia/Jakarta sebagai 'YYYY-MM-DD HH:MM:SS'. */
export function jakartaPlusMinutes(minutes: number): string {
  return nowJakarta(minutes * 60_000);
}

/** Hari ini di Asia/Jakarta sebagai 'YYYY-MM-DD'. */
/** Username PPPoE otomatis: 'YYYYMMDDHHMMSS' Asia/Jakarta. */
export function pppoeUsernameJakarta(offsetMs = 0): string {
  return nowJakarta(offsetMs).replace(/[-: ]/g, '');
}

export function todayJakarta(): string {
  return dateFmt.format(new Date());
}

/** Bulan berjalan di Asia/Jakarta sebagai 'YYYY-MM'. */
export function monthJakarta(): string {
  return todayJakarta().slice(0, 7);
}

/** Jam sekarang di Asia/Jakarta sebagai 'HH:MM' (24 jam). */
export function timeJakartaHHMM(): string {
  return timeFmt.format(new Date());
}
