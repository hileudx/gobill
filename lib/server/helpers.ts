import { nowJakarta } from './time';

export function toInt(v: any, def = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.trunc(n) : def;
}
export function toStr(v: any) { return v == null ? '' : String(v); }
export function escapeLike(s: string) {
  return s.replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_');
}
export function stripPasswords(rows: any[]) {
  return rows.map(r => {
    const { api_password: _api_password, ...rest } = r || {};
    return rest;
  });
}
export function empty<T>(v: T[] | null | undefined): T[] { return v || []; }

export function isPgMode() {
  return !!(process.env.SUPABASE_DB_URL || process.env.DATABASE_URL) && process.env.GOBILL_FORCE_SQLITE !== '1' && !process.env.TURSO_DATABASE_URL;
}

// Nama lama dipertahankan untuk pemanggil yang ada; nilainya kini selalu
// Asia/Jakarta (zona bisnis), bukan localtime server. Lihat lib/server/time.ts.
export function nowLocalString() {
  return nowJakarta();
}
