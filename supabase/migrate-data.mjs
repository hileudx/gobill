// Migrasi data SQLite lokal -> Supabase Postgres. Jalankan: SUPABASE_DB_URL=... node supabase/migrate-data.mjs
// Urutan FK aman: users, routers, packages, settings, customers, invoices, payments, wa_logs, wa_queue, odp
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import pg from 'pg';
const url = process.env.SUPABASE_DB_URL || process.env.DATABASE_URL;
if (!url) { console.error('SUPABASE_DB_URL belum diset.'); process.exit(1); }
const lite = new DatabaseSync(path.join(process.cwd(), 'data', 'gobill.sqlite'), { readOnly: true });
const pool = new pg.Pool({ connectionString: url, ssl: { rejectUnauthorized: false } });
const tables = ['users','routers','packages','settings','customers','invoices','payments','wa_logs','wa_queue','odp'];
const tsCols = new Set(['last_check','last_seen','created_at','tanggal_lunas','tanggal_bayar','scheduled_at','sent_at']);
for (const t of tables) {
  let rows;
  try { rows = lite.prepare(`SELECT * FROM ${t}`).all(); } catch (e) { console.log(t, 'skip:', e.message); continue; }
  if (!rows.length) { console.log(t, '0 rows'); continue; }
  const cols = Object.keys(rows[0]);
  const vals = rows.map(r => cols.map(c => {
    let v = r[c];
    if (v == null) return null;
    if (tsCols.has(c) && typeof v === 'string' && v && !/^\d{4}-\d{2}-\d{2}T/.test(v)) v = v.replace(' ', 'T') + '+07:00';
    // tanggal_dibuat/batas_bayar di SQLite text 'YYYY-MM-DD' -> pastikan format date
    return v;
  }));
  const ph = cols.map((_, i) => '$' + (i + 1)).join(',');
  const conflict = t === 'settings' ? ' ON CONFLICT (kunci) DO UPDATE SET nilai=EXCLUDED.nilai'
    : t === 'invoices' ? ' ON CONFLICT (nomor_tagihan) DO NOTHING'
    : t === 'users' ? ' ON CONFLICT (username) DO NOTHING' : '';
  const sql = `INSERT INTO public.${t} (${cols.join(',')}) VALUES (${ph})${conflict}`;
  for (const row of vals) await pool.query(sql, row);
  if (cols.includes('id')) await pool.query(`SELECT setval(pg_get_serial_sequence('public.${t}','id'), COALESCE(MAX(id),1)) FROM public.${t}`);
  console.log(t, rows.length, 'rows OK');
}
await pool.end();
console.log('Selesai.');
