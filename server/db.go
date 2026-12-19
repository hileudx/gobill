package main

import (
	"context"
	"crypto/tls"
	"database/sql"
	"fmt"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
	"golang.org/x/crypto/bcrypt"
	_ "modernc.org/sqlite"
)

var (
	usePG  bool
	pgPool *pgxpool.Pool
	sqlite *sql.DB
	dbURL  string
)

type ExecResult struct {
	LastInsertID int64
	Changes      int64
}

// ---------- konversi dialek SQLite -> Postgres (port dari toPg di db.ts) ----------
var pgConversions = []struct {
	re  *regexp.Regexp
	rep string
}{
	{regexp.MustCompile(`(?i)datetime\('now',[ \t]*'localtime',[ \t]*'\+'[ \t]*\|\|[ \t]*\?[ \t]*\|\|[ \t]*'[ \t]*(\w+)'\)`), "(now() + (($1)::int) * interval '1 $1')"},
	{regexp.MustCompile(`(?i)date\('now',[ \t]*'localtime',[ \t]*'\+?'[ \t]*\|\|[ \t]*\?[ \t]*\|\|[ \t]*'[ \t]*day'\)`), "(current_date + (?::int))"},
	{regexp.MustCompile(`(?i)datetime\('now',[ \t]*'localtime',[ \t]*'\+[ \t]*15 minutes'\)`), "(now() + interval '15 minutes')"},
	{regexp.MustCompile(`(?i)date\('now',[ \t]*'localtime'[ \t]*,[ \t]*'\+[ \t]*15 minutes'\)`), "(current_date + 15)"},
	{regexp.MustCompile(`(?i)datetime\('now',[ \t]*'localtime',[ \t]*'\+([0-9]+) (minutes|hours|days)'\)`), "(now() + interval '$1 $2')"},
	{regexp.MustCompile(`(?i)datetime\('now',[ \t]*'localtime'\)`), "now()"},
	{regexp.MustCompile(`(?i)datetime\('now'\)`), "now()"},
	{regexp.MustCompile(`(?i)date\('now',[ \t]*'localtime',[ \t]*'\+[ \t]*15 minutes'\)`), "(current_date + 15)"},
	{regexp.MustCompile(`(?i)date\('now',[ \t]*'localtime'\)`), "current_date"},
	{regexp.MustCompile(`(?i)date\(\s*'now'\s*,\s*'localtime'\s*,[^)]*\)`), "current_date"},
	{regexp.MustCompile(`(?i)datetime\('now',[ \t]*'localtime',[ \t]*'\+?([0-9]+) (\w+)'\)`), "(now() + interval '$1 $2')"},
	{regexp.MustCompile(`(?i)datetime\(\s*'now'\s*,\s*'localtime'\s*,[^)]*\)`), "now()"},
	{regexp.MustCompile(`(?i)datetime\((\w+)\)`), "($1)::timestamptz"},
	{regexp.MustCompile(`(?i)INSERT OR IGNORE INTO`), "INSERT INTO"},
	{regexp.MustCompile(`(?i)INSERT OR REPLACE INTO`), "INSERT INTO"},
}

func toPg(s string) string {
	for _, c := range pgConversions {
		s = c.re.ReplaceAllString(s, c.rep)
	}
	return s
}

// ilikeRe: operator pencarian tidak sensitif huruf besar/kecil. Kode sumber selalu
// menulis ILIKE; di SQLite tidak ada ILIKE sehingga diubah balik ke LIKE (LIKE di
// SQLite memang sudah tidak sensitif huruf untuk ASCII). Di Postgres ILIKE dipertahankan.
var ilikeRe = regexp.MustCompile(`(?i)\bilike\b`)

func toSQLite(s string) string {
	return ilikeRe.ReplaceAllString(s, "LIKE")
}

// numbered: ? -> $1..$n (params sudah sejajar urutan ? di SQL).
// ? di dalam literal string ('...') tidak disentuh — SQL kita tidak memakai string literal
// multi-baris dengan ', jadi penangannya sederhana: abaikan isi di antara dua ' berpasangan.
func numbered(sql string, params []any) (string, []any) {
	var b strings.Builder
	idx := 0
	vals := make([]any, 0, len(params))
	inStr := false
	for i := 0; i < len(sql); i++ {
		c := sql[i]
		if inStr {
			b.WriteByte(c)
			if c == '\'' {
				// '' di dalam literal = quote lolos, tetap di dalam string
				if i+1 < len(sql) && sql[i+1] == '\'' {
					b.WriteByte(sql[i+1])
					i++
				} else {
					inStr = false
				}
			}
			continue
		}
		if c == '\'' {
			inStr = true
			b.WriteByte(c)
			continue
		}
		if c == '?' {
			idx++
			b.WriteByte('$')
			b.WriteString(strconv.Itoa(idx))
			if idx-1 < len(params) {
				vals = append(vals, params[idx-1])
			} else {
				vals = append(vals, nil)
			}
			continue
		}
		b.WriteByte(c)
	}
	// sisa param tak terpakai (seharusnya tak ada) dibuang
	return b.String(), vals
}

func plainVal(v any) any {
	switch x := v.(type) {
	case nil:
		return nil
	case time.Time:
		return x.Format("2006-01-02 15:04:05")
	case []byte:
		return string(x)
	case pgtype.Numeric:
		if f, err := x.Float64Value(); err == nil && f.Valid {
			return f.Float64
		}
		if x.Valid {
			return x.Int.String()
		}
		return nil
	case float64:
		return x
	case float32:
		return float64(x)
	case int64:
		// pgx bigint & sqlite integer sama-sama int64; JSON encode sebagai angka
		return x
	case int32:
		return int64(x)
	case bool:
		return x
	case string:
		return x
	default:
		return fmt.Sprint(x)
	}
}

func queryAll(ctx context.Context, sqlText string, params ...any) ([]map[string]any, error) {
	if tursoEnabled() {
		return tursoQueryAll(ctx, sqlText, params...)
	}
	if usePG {
		text, vals := numbered(toPg(sqlText), params)
		rows, err := pgPool.Query(ctx, text, vals...)
		if err != nil {
			return nil, err
		}
		defer rows.Close()
		return scanRows(rows)
	}
	rows, err := sqlite.QueryContext(ctx, toSQLite(sqlText), params...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	return scanSQLRows(rows)
}

func queryOne(ctx context.Context, sqlText string, params ...any) (map[string]any, error) {
	rows, err := queryAll(ctx, sqlText, params...)
	if err != nil {
		return nil, err
	}
	if len(rows) == 0 {
		return nil, nil
	}
	return rows[0], nil
}

func scanRows(rows pgx.Rows) ([]map[string]any, error) {
	out := []map[string]any{}
	fields := rows.FieldDescriptions()
	for rows.Next() {
		vals := make([]any, len(fields))
		ptrs := make([]any, len(fields))
		for i := range vals {
			ptrs[i] = &vals[i]
		}
		if err := rows.Scan(ptrs...); err != nil {
			return nil, err
		}
		m := make(map[string]any, len(fields))
		for i, f := range fields {
			m[f.Name] = plainVal(vals[i])
		}
		out = append(out, m)
	}
	return out, rows.Err()
}

func scanSQLRows(rows *sql.Rows) ([]map[string]any, error) {
	out := []map[string]any{}
	cols, err := rows.Columns()
	if err != nil {
		return nil, err
	}
	for rows.Next() {
		vals := make([]any, len(cols))
		ptrs := make([]any, len(cols))
		for i := range vals {
			ptrs[i] = &vals[i]
		}
		if err := rows.Scan(ptrs...); err != nil {
			return nil, err
		}
		m := make(map[string]any, len(cols))
		for i, c := range cols {
			m[c] = plainVal(vals[i])
		}
		out = append(out, m)
	}
	return out, rows.Err()
}

func queryExec(ctx context.Context, sqlText string, params ...any) (ExecResult, error) {
	if tursoEnabled() {
		return tursoQueryExec(ctx, sqlText, params...)
	}
	if usePG {
		s := toPg(sqlText)
		isInsert := regexp.MustCompile(`(?i)^\s*insert\b`).MatchString(s)
		if isInsert && !regexp.MustCompile(`(?i)returning\b`).MatchString(s) {
			s += " RETURNING *"
		}
		text, vals := numbered(s, params)
		rows, err := pgPool.Query(ctx, text, vals...)
		if err != nil {
			// INSERT ... ON CONFLICT DO NOTHING yang tak konflik? tetap error asli
			return ExecResult{}, err
		}
		defer rows.Close()
		var lastID int64
		changes := int64(0)
		for rows.Next() {
			changes++
			// ambil kolom id bila ada
			fields := rows.FieldDescriptions()
			vv := make([]any, len(fields))
			ptrs := make([]any, len(fields))
			for i := range vv {
				ptrs[i] = &vv[i]
			}
			if e := rows.Scan(ptrs...); e == nil {
				for i, f := range fields {
					if f.Name == "id" {
						switch n := vv[i].(type) {
						case int64:
							lastID = n
						case int32:
							lastID = int64(n)
						case int:
							lastID = int64(n)
						}
					}
				}
			}
		}
		if err := rows.Err(); err != nil {
			return ExecResult{}, err
		}
		return ExecResult{LastInsertID: lastID, Changes: changes}, nil
	}
	res, err := sqlite.ExecContext(ctx, toSQLite(sqlText), params...)
	if err != nil {
		return ExecResult{}, err
	}
	lid, _ := res.LastInsertId()
	ch, _ := res.RowsAffected()
	return ExecResult{LastInsertID: lid, Changes: ch}, nil
}

// setting
func getSetting(ctx context.Context, key string, def string) string {
	row, err := queryOne(ctx, "SELECT nilai FROM settings WHERE kunci = ?", key)
	if err != nil || row == nil || row["nilai"] == nil {
		return def
	}
	return fmt.Sprint(row["nilai"])
}

// dbFail menulis respons 500 bila err != nil dan mengembalikan true (caller: if dbFail(...) { return }).
func dbFail(w http.ResponseWriter, err error, what string) bool {
	if err != nil {
		log.Printf("[db] %s gagal: %v", what, err)
		fail(w, 500, "Gagal menyimpan data ("+what+"). Silakan coba lagi.")
		return true
	}
	return false
}

// execFail menjalankan queryExec dan, bila gagal, membalas 500 + mengembalikan true.
func execFail(w http.ResponseWriter, ctx context.Context, what, sqlText string, params ...any) bool {
	_, err := queryExec(ctx, sqlText, params...)
	return dbFail(w, err, what)
}

// reencryptLegacyRouterPasswords: password router yang masih terenkripsi kunci legacy
// ditulis ulang dengan kunci SESSION_SECRET saat ini, agar legacyKey() bisa dihapus nanti.
func reencryptLegacyRouterPasswords(ctx context.Context) {
	rows, err := queryAll(ctx, "SELECT id,api_password FROM routers WHERE api_password IS NOT NULL AND api_password != ''")
	if err != nil {
		log.Printf("[crypto] cek password legacy gagal: %v", err)
		return
	}
	n := 0
	for _, row := range rows {
		m := map[string]any{"id": row["id"], "api_password": row["api_password"]}
		dec := decryptRouter(m)
		if dec["_pw_legacy_key"] == true {
			if _, err := queryExec(ctx, "UPDATE routers SET api_password=? WHERE id=?", encryptPassword(toStr(dec["api_password"])), toInt64(row["id"])); err != nil {
				log.Printf("[crypto] re-encrypt router %v gagal: %v", row["id"], err)
			} else {
				n++
			}
		}
	}
	if n > 0 {
		log.Printf("[crypto] %d password router ditulis ulang dengan kunci aktif.", n)
	}
}

func saveSetting(ctx context.Context, key, value string) error {
	_, err := queryExec(ctx, "INSERT INTO settings (kunci, nilai) VALUES (?,?) ON CONFLICT(kunci) DO UPDATE SET nilai=excluded.nilai", key, value)
	return err
}

// txExecResult menjalankan sqls dalam satu transaksi dan mengembalikan daftar
// baris-terpengaruh per statement (untuk guard atomik, mis. bayar tagihan).
func txExecResult(ctx context.Context, sqls [][]any) ([]int64, error) {
	if tursoEnabled() {
		return tursoTxExecAll(ctx, sqls)
	}
	if usePG {
		conn, err := pgPool.Acquire(ctx)
		if err != nil {
			return nil, err
		}
		defer conn.Release()
		if _, err := conn.Exec(ctx, "BEGIN"); err != nil {
			return nil, err
		}
		committed := false
		defer func() {
			if !committed {
				conn.Exec(ctx, "ROLLBACK")
			}
		}()
		out := make([]int64, 0, len(sqls))
		for _, item := range sqls {
			if len(item) == 0 {
				out = append(out, 0)
				continue
			}
			sqlText, _ := item[0].(string)
			text, vals := numbered(toPg(sqlText), item[1:])
			ct, err := conn.Exec(ctx, text, vals...)
			if err != nil {
				return nil, err
			}
			out = append(out, ct.RowsAffected())
		}
		if _, err := conn.Exec(ctx, "COMMIT"); err != nil {
			return nil, err
		}
		committed = true
		return out, nil
	}
	tx, err := sqlite.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	out := make([]int64, 0, len(sqls))
	for _, item := range sqls {
		if len(item) == 0 {
			out = append(out, 0)
			continue
		}
		sqlText, _ := item[0].(string)
		res, err := tx.ExecContext(ctx, toSQLite(sqlText), item[1:]...)
		if err != nil {
			return nil, err
		}
		n, _ := res.RowsAffected()
		out = append(out, n)
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return out, nil
}

// transaksi manual satu koneksi
func txExec(ctx context.Context, sqls [][]any) error {
	if tursoEnabled() {
		return tursoTxExec(ctx, sqls)
	}
	if usePG {
		conn, err := pgPool.Acquire(ctx)
		if err != nil {
			return err
		}
		defer conn.Release()
		if _, err := conn.Exec(ctx, "BEGIN"); err != nil {
			return err
		}
		committed := false
		defer func() {
			if !committed {
				conn.Exec(ctx, "ROLLBACK")
			}
		}()
		for _, item := range sqls {
			if len(item) == 0 {
				continue
			}
			sqlText, _ := item[0].(string)
			text, vals := numbered(toPg(sqlText), item[1:])
			if _, err := conn.Exec(ctx, text, vals...); err != nil {
				return err
			}
		}
		if _, err := conn.Exec(ctx, "COMMIT"); err != nil {
			return err
		}
		committed = true
		return nil
	}
	tx, err := sqlite.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	for _, item := range sqls {
		if len(item) == 0 {
			continue
		}
		sqlText, _ := item[0].(string)
		if _, err := tx.ExecContext(ctx, toSQLite(sqlText), item[1:]...); err != nil {
			return err
		}
	}
	return tx.Commit()
}

var defaultSettings = map[string]string{
	"wa_enabled":        "0",
	"wa_api_url":        "http://127.0.0.1:3000",
	"wa_api_token":      "",
	"wa_device_id":      "",
	"wa_delay_detik":    "15",
	"wa_jitter_detik":   "10",
	"wa_max_per_run":    "20",
	"wa_jam_mulai":      "07:00",
	"wa_jam_selesai":    "21:00",
	"wa_public_base":    "",
	"wa_kwitansi_image": "1",
}

func initDb(ctx context.Context) error {
	if usePG && !tursoEnabled() {
		c, err := queryOne(ctx, "SELECT COUNT(*) as c FROM users")
		if err == nil && c != nil {
			cnt := toInt64(c["c"])
			if cnt == 0 {
				if pw := os.Getenv("ADMIN_PASSWORD"); pw != "" {
					hash, herr := bcrypt.GenerateFromPassword([]byte(pw), 10)
					if herr == nil {
						_, _ = queryExec(ctx, "INSERT INTO users (username,password,name,role) VALUES (?,?,?,?)", "admin", string(hash), "Super Admin", "super_admin")
						log.Println("[init] Default user created: admin (password dari env ADMIN_PASSWORD)")
					}
				} else {
					log.Println("[init] Tabel users kosong dan ADMIN_PASSWORD tidak diset — user awal tidak dibuat.")
				}
			}
		}
		_, _ = queryExec(ctx, "ALTER TABLE customers ADD COLUMN IF NOT EXISTS foto_rumah TEXT")
		_, _ = queryExec(ctx, "ALTER TABLE payments ADD COLUMN IF NOT EXISTS metode TEXT DEFAULT ''")
		_, _ = queryExec(ctx, "ALTER TABLE users ADD COLUMN IF NOT EXISTS session_version BIGINT NOT NULL DEFAULT 0")
		_, _ = queryExec(ctx, "CREATE UNIQUE INDEX IF NOT EXISTS uq_invoices_customer_periode ON invoices(customer_id, periode_bulan)")
		for k, v := range defaultSettings {
			_, _ = queryExec(ctx, "INSERT INTO settings (kunci,nilai) VALUES (?,?) ON CONFLICT(kunci) DO NOTHING", k, v)
		}
		return nil
	}
	// SQLite: schema persis db.ts
	stmts := []string{
		`CREATE TABLE IF NOT EXISTS users (
	      id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT NOT NULL UNIQUE, password TEXT NOT NULL,
	      name TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'super_admin' CHECK(role IN ('super_admin','admin','teknisi')), permissions TEXT NOT NULL DEFAULT '',
	      session_version INTEGER NOT NULL DEFAULT 0
	    )`,
		`CREATE TABLE IF NOT EXISTS routers (
	      id INTEGER PRIMARY KEY AUTOINCREMENT, lokasi_site TEXT, ip_address TEXT NOT NULL, api_username TEXT NOT NULL,
	      api_password TEXT NOT NULL DEFAULT '', api_port INTEGER NOT NULL DEFAULT 8728, status TEXT DEFAULT 'unknown',
	      last_check TEXT, remote_port INTEGER DEFAULT 22
	    )`,
		`CREATE TABLE IF NOT EXISTS packages (
	      id INTEGER PRIMARY KEY AUTOINCREMENT, nama_paket TEXT NOT NULL, harga REAL NOT NULL DEFAULT 0,
	      profile_mikrotik TEXT NOT NULL DEFAULT 'default'
	    )`,
		`CREATE TABLE IF NOT EXISTS customers (
	      id INTEGER PRIMARY KEY AUTOINCREMENT, nama_pelanggan TEXT NOT NULL, alamat TEXT, whatsapp TEXT, pppoe_username TEXT,
	      router_id INTEGER REFERENCES routers(id) ON DELETE SET NULL, package_id INTEGER REFERENCES packages(id) ON DELETE SET NULL,
	      status TEXT NOT NULL DEFAULT 'aktif' CHECK(status IN ('aktif','isolir')), status_koneksi TEXT DEFAULT 'offline',
	      ip TEXT, last_seen TEXT, foto_rumah TEXT, created_at TEXT DEFAULT (datetime('now','localtime'))
	    )`,
		`CREATE TABLE IF NOT EXISTS invoices (
	      id INTEGER PRIMARY KEY AUTOINCREMENT, nomor_tagihan TEXT NOT NULL UNIQUE,
	      customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE, periode_bulan TEXT NOT NULL,
	      total_tagihan REAL NOT NULL DEFAULT 0, tanggal_dibuat TEXT, batas_bayar TEXT, tanggal_lunas TEXT,
	      status TEXT NOT NULL DEFAULT 'unpaid'
	    )`,
		`CREATE TABLE IF NOT EXISTS payments (
	      id INTEGER PRIMARY KEY AUTOINCREMENT, invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
	      nominal_bayar REAL NOT NULL DEFAULT 0, tanggal_bayar TEXT,
	      diproses_oleh INTEGER REFERENCES users(id) ON DELETE SET NULL, keterangan TEXT, metode TEXT DEFAULT ''
	    )`,
		`CREATE TABLE IF NOT EXISTS settings (kunci TEXT PRIMARY KEY, nilai TEXT)`,
		`CREATE TABLE IF NOT EXISTS wa_logs (
	      id INTEGER PRIMARY KEY AUTOINCREMENT, customer_id INTEGER, tipe TEXT, target TEXT, pesan TEXT, status TEXT,
	      respon TEXT, created_at TEXT DEFAULT (datetime('now','localtime'))
	    )`,
		`CREATE TABLE IF NOT EXISTS wa_queue (
	      id INTEGER PRIMARY KEY AUTOINCREMENT, customer_id INTEGER, tipe TEXT, target TEXT, pesan TEXT,
	      status TEXT NOT NULL DEFAULT 'pending', attempts INTEGER NOT NULL DEFAULT 0, respon TEXT,
	      scheduled_at TEXT DEFAULT (datetime('now','localtime')), sent_at TEXT, created_at TEXT DEFAULT (datetime('now','localtime'))
	    )`,
		`CREATE TABLE IF NOT EXISTS odp (
	      id INTEGER PRIMARY KEY AUTOINCREMENT, nama_odp TEXT NOT NULL, koordinat TEXT, latitude REAL, longitude REAL,
	      created_at TEXT DEFAULT (datetime('now','localtime'))
	    )`,
		`CREATE TABLE IF NOT EXISTS olts (
	      id INTEGER PRIMARY KEY AUTOINCREMENT, nama_olt TEXT NOT NULL, lokasi TEXT, url_remote TEXT,
	      created_at TEXT DEFAULT (datetime('now','localtime'))
	    )`,
		`CREATE INDEX IF NOT EXISTS idx_customers_status ON customers(status)`,
		`CREATE INDEX IF NOT EXISTS idx_invoices_customer ON invoices(customer_id)`,
		`CREATE INDEX IF NOT EXISTS idx_invoices_periode ON invoices(periode_bulan)`,
		`CREATE INDEX IF NOT EXISTS idx_wa_queue_status ON wa_queue(status, scheduled_at)`,
		`CREATE UNIQUE INDEX IF NOT EXISTS uq_invoices_customer_periode ON invoices(customer_id, periode_bulan)`,
	}
	if tursoEnabled() {
		if err := tursoSeq(ctx, stmts); err != nil {
			return err
		}
		_, _ = tursoQueryExec(ctx, "ALTER TABLE users ADD COLUMN permissions TEXT NOT NULL DEFAULT ''")
		_, _ = tursoQueryExec(ctx, "ALTER TABLE users ADD COLUMN session_version INTEGER NOT NULL DEFAULT 0")
		// ponytail: rebuild tabel agar CHECK menerima role 'admin'.
		// Turso/libSQL = SQLite, jadi RENAME + CREATE + INSERT SELECT aman.
		// Upgrade path: tidak ada (cek schema sekali per boot, murah).
		{
			ddl := ""
			if r, _ := queryOne(ctx, "SELECT sql FROM sqlite_master WHERE type='table' AND name='users'"); r != nil {
				ddl = toStr(r["sql"])
			}
			if !strings.Contains(ddl, "'admin'") {
				// ponytail: jangan RENAME users (SQLite menulis ulang FK tabel lain ke nama lama).
				// Buat tabel baru, salin, drop lama, rename baru.
				_, _ = tursoQueryExec(ctx, "PRAGMA foreign_keys=OFF")
				_ = tursoSeq(ctx, []string{
					"CREATE TABLE users_new (id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT NOT NULL UNIQUE, password TEXT NOT NULL, name TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'super_admin' CHECK(role IN ('super_admin','admin','teknisi')), permissions TEXT NOT NULL DEFAULT '', session_version INTEGER NOT NULL DEFAULT 0)",
					"INSERT INTO users_new (id,username,password,name,role,permissions,session_version) SELECT id,username,password,name,role,COALESCE(permissions,''),COALESCE(session_version,0) FROM users",
					"DROP TABLE users",
					"ALTER TABLE users_new RENAME TO users",
					"PRAGMA foreign_keys=ON",
				})
			}
		}
		_, _ = tursoQueryExec(ctx, "ALTER TABLE customers ADD COLUMN foto_rumah TEXT")
		_, _ = tursoQueryExec(ctx, "ALTER TABLE payments ADD COLUMN metode TEXT DEFAULT ''")
		// ponytail: pulihkan FK payments bila sempat tertulis ke users_old_admin oleh rebuild lama.
		if r, _ := queryOne(ctx, "SELECT name FROM sqlite_master WHERE type='table' AND name='payments' AND sql LIKE '%users_old_admin%'"); r != nil {
			_, _ = tursoQueryExec(ctx, "PRAGMA foreign_keys=OFF")
			_ = tursoSeq(ctx, []string{
				"CREATE TABLE payments_new (id INTEGER PRIMARY KEY AUTOINCREMENT, invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE, nominal_bayar REAL NOT NULL DEFAULT 0, tanggal_bayar TEXT, diproses_oleh INTEGER REFERENCES users(id) ON DELETE SET NULL, keterangan TEXT, metode TEXT DEFAULT '')",
				"INSERT INTO payments_new (id,invoice_id,nominal_bayar,tanggal_bayar,diproses_oleh,keterangan,metode) SELECT id,invoice_id,nominal_bayar,tanggal_bayar,diproses_oleh,keterangan,metode FROM payments",
				"DROP TABLE payments",
				"ALTER TABLE payments_new RENAME TO payments",
				"PRAGMA foreign_keys=ON",
			})
		}
	} else {
		for _, s := range stmts {
			if _, err := sqlite.ExecContext(ctx, s); err != nil {
				return err
			}
		}
		_, _ = sqlite.ExecContext(ctx, "ALTER TABLE users ADD COLUMN permissions TEXT NOT NULL DEFAULT ''")
		_, _ = sqlite.ExecContext(ctx, "ALTER TABLE users ADD COLUMN session_version INTEGER NOT NULL DEFAULT 0")
		// ponytail: rebuild tabel agar CHECK menerima role 'admin' (sama seperti jalur Turso).
		{
			ddl := ""
			if r, _ := queryOne(ctx, "SELECT sql FROM sqlite_master WHERE type='table' AND name='users'"); r != nil {
				ddl = toStr(r["sql"])
			}
			if !strings.Contains(ddl, "'admin'") {
				// ponytail: jangan RENAME users (SQLite menulis ulang FK tabel lain ke nama lama).
				_, _ = sqlite.ExecContext(ctx, "PRAGMA foreign_keys=OFF")
				stmts2 := []string{
					"CREATE TABLE users_new (id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT NOT NULL UNIQUE, password TEXT NOT NULL, name TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'super_admin' CHECK(role IN ('super_admin','admin','teknisi')), permissions TEXT NOT NULL DEFAULT '', session_version INTEGER NOT NULL DEFAULT 0)",
					"INSERT INTO users_new (id,username,password,name,role,permissions,session_version) SELECT id,username,password,name,role,COALESCE(permissions,''),COALESCE(session_version,0) FROM users",
					"DROP TABLE users",
					"ALTER TABLE users_new RENAME TO users",
					"PRAGMA foreign_keys=ON",
				}
				for _, s := range stmts2 {
					_, _ = sqlite.ExecContext(ctx, s)
				}
			}
		}
		_, _ = sqlite.ExecContext(ctx, "ALTER TABLE customers ADD COLUMN foto_rumah TEXT")
		_, _ = sqlite.ExecContext(ctx, "ALTER TABLE payments ADD COLUMN metode TEXT DEFAULT ''")
		if r, _ := queryOne(ctx, "SELECT name FROM sqlite_master WHERE type='table' AND name='payments' AND sql LIKE '%users_old_admin%'"); r != nil {
			_, _ = sqlite.ExecContext(ctx, "PRAGMA foreign_keys=OFF")
			for _, s := range []string{
				"CREATE TABLE payments_new (id INTEGER PRIMARY KEY AUTOINCREMENT, invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE, nominal_bayar REAL NOT NULL DEFAULT 0, tanggal_bayar TEXT, diproses_oleh INTEGER REFERENCES users(id) ON DELETE SET NULL, keterangan TEXT, metode TEXT DEFAULT '')",
				"INSERT INTO payments_new (id,invoice_id,nominal_bayar,tanggal_bayar,diproses_oleh,keterangan,metode) SELECT id,invoice_id,nominal_bayar,tanggal_bayar,diproses_oleh,keterangan,metode FROM payments",
				"DROP TABLE payments",
				"ALTER TABLE payments_new RENAME TO payments",
				"PRAGMA foreign_keys=ON",
			} {
				_, _ = sqlite.ExecContext(ctx, s)
			}
		}
	}
	c, _ := queryOne(ctx, "SELECT COUNT(*) as c FROM users")
	if c != nil && toInt64(c["c"]) == 0 {
		if pw := os.Getenv("ADMIN_PASSWORD"); pw != "" {
			hash, herr := bcrypt.GenerateFromPassword([]byte(pw), 10)
			if herr == nil {
				_, _ = queryExec(ctx, "INSERT INTO users (username,password,name,role) VALUES (?,?,?,?)", "admin", string(hash), "Super Admin", "super_admin")
				log.Println("[init] Default user created: admin (password dari env ADMIN_PASSWORD)")
			}
		} else {
			log.Println("[init] Tabel users kosong dan ADMIN_PASSWORD tidak diset — user awal tidak dibuat.")
		}
	}
	// task spec: seed admin bcrypt ADMIN_PASSWORD default admin123 (SQLite-only bila env kosong & users kosong)
	if c != nil && toInt64(c["c"]) == 0 {
		// sudah ditangani di atas bila ADMIN_PASSWORD ada; bila kosong dan spec minta default admin123:
		// db.ts asli TIDAK membuat user bila ADMIN_PASSWORD kosong. Pertahankan db.ts, KECUALI env GOBILL_SEED_ADMIN123=1
		if os.Getenv("GOBILL_SEED_ADMIN123") == "1" {
			hash, _ := bcrypt.GenerateFromPassword([]byte("admin123"), 10)
			_, _ = queryExec(ctx, "INSERT INTO users (username,password,name,role) VALUES (?,?,?,?)", "admin", string(hash), "Super Admin", "super_admin")
		}
	}
	for k, v := range defaultSettings {
		if tursoEnabled() {
			_, _ = tursoQueryExec(ctx, "INSERT OR IGNORE INTO settings (kunci,nilai) VALUES (?,?)", k, v)
		} else {
			_, _ = sqlite.ExecContext(ctx, "INSERT OR IGNORE INTO settings (kunci,nilai) VALUES (?,?)", k, v)
		}
	}
	return nil
}

func openDB(ctx context.Context) error {
	if raw := os.Getenv("TURSO_DATABASE_URL"); raw != "" && os.Getenv("GOBILL_FORCE_SQLITE") != "1" {
		if os.Getenv("TURSO_AUTH_TOKEN") == "" {
			return fmt.Errorf("TURSO_DATABASE_URL disetel tapi TURSO_AUTH_TOKEN kosong")
		}
		tursoURL = tursoBaseURL(raw)
		tursoToken = os.Getenv("TURSO_AUTH_TOKEN")
		usePG = false
		if err := tursoHealth(ctx); err != nil {
			return fmt.Errorf("turso tidak terjangkau: %w", err)
		}
		log.Printf("[db] Turso aktif: %s", tursoURL)
		return nil
	}
	tursoURL, tursoToken = "", ""
	if os.Getenv("GOBILL_FORCE_SQLITE") == "1" {
		dbURL = ""
	} else {
		dbURL = os.Getenv("SUPABASE_DB_URL")
		if dbURL == "" {
			dbURL = os.Getenv("DATABASE_URL")
		}
	}
	if dbURL != "" {
		usePG = true
		poolCfg, err := pgxpool.ParseConfig(dbURL)
		if err != nil {
			return err
		}
		// Verifikasi sertifikat TLS secara normal. InsecureSkipVerify hanya bila operator
		// secara eksplisit menyetel PG_INSECURE_TLS=1 (mis. pooler lokal tanpa CA) — bukan default.
		if os.Getenv("PG_INSECURE_TLS") == "1" {
			poolCfg.ConnConfig.TLSConfig = &tls.Config{InsecureSkipVerify: true} //nolint:gosec
			log.Printf("[db] PERINGATAN: PG_INSECURE_TLS=1 — verifikasi sertifikat database DIMATIKAN.")
		}
		poolCfg.MaxConns = 5
		pool, err := pgxpool.NewWithConfig(ctx, poolCfg)
		if err != nil {
			return err
		}
		pgPool = pool
		return nil
	}
	usePG = false
	dir := filepath.Join(cwd(), "data")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return err
	}
	path := filepath.Join(dir, "gobill.sqlite")
	db, err := sql.Open("sqlite", "file:"+path+"?_pragma=journal_mode(WAL)&_pragma=foreign_keys(1)&_pragma=busy_timeout(5000)&_pragma=case_sensitive_like(0)")
	if err != nil {
		return err
	}
	db.SetMaxOpenConns(1)
	sqlite = db
	if _, err := db.Exec("PRAGMA journal_mode = WAL;"); err != nil {
		return err
	}
	if _, err := db.Exec("PRAGMA foreign_keys = ON;"); err != nil {
		return err
	}
	return nil
}

func toInt64(v any) int64 {
	switch x := v.(type) {
	case nil:
		return 0
	case int64:
		return x
	case int32:
		return int64(x)
	case int:
		return int64(x)
	case float64:
		return int64(x)
	case string:
		n, _ := strconv.ParseInt(x, 10, 64)
		if n != 0 {
			return n
		}
		f, _ := strconv.ParseFloat(x, 64)
		return int64(f)
	default:
		return 0
	}
}

func toFloat(v any) float64 {
	switch x := v.(type) {
	case nil:
		return 0
	case float64:
		return x
	case float32:
		return float64(x)
	case int64:
		return float64(x)
	case int32:
		return float64(x)
	case int:
		return float64(x)
	case string:
		f, _ := strconv.ParseFloat(strings.TrimSpace(x), 64)
		return f
	default:
		return 0
	}
}

func toStr(v any) string {
	if v == nil {
		return ""
	}
	switch x := v.(type) {
	case string:
		return x
	case []byte:
		return string(x)
	case bool:
		if x {
			return "true"
		}
		return "false"
	default:
		return fmt.Sprint(x)
	}
}

func nowLocal() string   { return time.Now().Format("2006-01-02 15:04:05") }
func todayLocal() string { return time.Now().Format("2006-01-02") }
func monthLocal() string { return time.Now().Format("2006-01") }
func substrDate(s string) string {
	if len(s) >= 10 {
		return s[:10]
	}
	return s
}
