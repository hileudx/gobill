package main

import (
	"context"
	"database/sql"
	"fmt"
	"log"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
)

var (
	tenantMu       sync.Mutex
	tenantMap      = make(map[string]*dbConn)
	tenantSlug     = regexp.MustCompile(`^[a-z0-9][a-z0-9_-]{0,31}$`)
	controlDB      *sql.DB
	controlTurso   *dbConn
)

// ---------- registry tenant (control DB lokal, terpisah dari DB tenant) ----------

func initControlDB(ctx context.Context) error {
	url := os.Getenv("CONTROL_TURSO_DATABASE_URL")
	token := os.Getenv("CONTROL_TURSO_AUTH_TOKEN")
	if url == "" {
		url = os.Getenv("TURSO_DATABASE_URL")
		if token == "" {
			token = os.Getenv("TURSO_AUTH_TOKEN")
		}
	}

	if url != "" && token != "" && os.Getenv("GOBILL_FORCE_SQLITE") != "1" {
		controlTurso = &dbConn{
			slug:       "control",
			tursoURL:   tursoBaseURL(url),
			tursoToken: token,
		}
		if err := tursoHealth(ctx, controlTurso); err != nil {
			return fmt.Errorf("control Turso tidak terjangkau: %w", err)
		}
		// Inisialisasi tabel tenants di Turso control DB
		_, err := tursoQueryExec(ctx, controlTurso, `CREATE TABLE IF NOT EXISTS tenants (
			slug TEXT PRIMARY KEY,
			nama TEXT NOT NULL DEFAULT '',
			driver TEXT NOT NULL DEFAULT 'sqlite' CHECK(driver IN ('sqlite','turso')),
			turso_url TEXT NOT NULL DEFAULT '',
			turso_token TEXT NOT NULL DEFAULT '',
			aktif INTEGER NOT NULL DEFAULT 1,
			created_at TEXT DEFAULT (datetime('now','localtime'))
		)`)
		if err != nil {
			return fmt.Errorf("gagal buat tabel tenants di control Turso: %w", err)
		}
		log.Printf("[tenant] Control DB aktif via Turso: %s", controlTurso.tursoURL)
		return nil
	}

	// Fallback ke SQLite lokal
	dir := filepath.Join(cwd(), "data")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return err
	}
	db, err := sql.Open("sqlite", "file:"+filepath.Join(dir, "control.sqlite")+"?_pragma=journal_mode(WAL)&_pragma=busy_timeout(5000)")
	if err != nil {
		return err
	}
	db.SetMaxOpenConns(1)
	_, err = db.ExecContext(ctx, `CREATE TABLE IF NOT EXISTS tenants (
		slug TEXT PRIMARY KEY,
		nama TEXT NOT NULL DEFAULT '',
		driver TEXT NOT NULL DEFAULT 'sqlite' CHECK(driver IN ('sqlite','turso')),
		turso_url TEXT NOT NULL DEFAULT '',
		turso_token TEXT NOT NULL DEFAULT '',
		aktif INTEGER NOT NULL DEFAULT 1,
		created_at TEXT DEFAULT (datetime('now','localtime'))
	)`)
	if err != nil {
		db.Close()
		return err
	}
	controlDB = db
	log.Printf("[tenant] Control DB aktif via SQLite lokal (data/control.sqlite)")
	return nil
}

type tenantRow struct {
	Slug, Nama, Driver, TursoURL, TursoToken string
	Aktif                                    bool
}

func tenantLookup(ctx context.Context, slug string) (*tenantRow, error) {
	if controlTurso != nil {
		rows, err := tursoQueryAll(ctx, controlTurso, "SELECT slug,nama,driver,turso_url,turso_token,aktif FROM tenants WHERE slug=?", slug)
		if err != nil || len(rows) == 0 {
			return nil, err
		}
		r := rows[0]
		return &tenantRow{
			Slug:       toStr(r["slug"]),
			Nama:       toStr(r["nama"]),
			Driver:     toStr(r["driver"]),
			TursoURL:   toStr(r["turso_url"]),
			TursoToken: toStr(r["turso_token"]),
			Aktif:      toInt64(r["aktif"]) != 0,
		}, nil
	}
	if controlDB == nil {
		return nil, nil
	}
	var t tenantRow
	var aktif int
	err := controlDB.QueryRowContext(ctx,
		"SELECT slug,nama,driver,turso_url,turso_token,aktif FROM tenants WHERE slug=?", slug).
		Scan(&t.Slug, &t.Nama, &t.Driver, &t.TursoURL, &t.TursoToken, &aktif)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	t.Aktif = aktif != 0
	return &t, nil
}

func tenantUpsert(ctx context.Context, t tenantRow) error {
	aktif := 0
	if t.Aktif {
		aktif = 1
	}
	if controlTurso != nil {
		_, err := tursoQueryExec(ctx, controlTurso,
			`INSERT INTO tenants (slug,nama,driver,turso_url,turso_token,aktif) VALUES (?,?,?,?,?,?)
			 ON CONFLICT(slug) DO UPDATE SET nama=excluded.nama,driver=excluded.driver,
			 turso_url=excluded.turso_url,turso_token=excluded.turso_token,aktif=excluded.aktif`,
			t.Slug, t.Nama, t.Driver, t.TursoURL, t.TursoToken, aktif)
		return err
	}
	if controlDB == nil {
		return fmt.Errorf("control DB belum diinisialisasi")
	}
	_, err := controlDB.ExecContext(ctx,
		`INSERT INTO tenants (slug,nama,driver,turso_url,turso_token,aktif) VALUES (?,?,?,?,?,?)
		 ON CONFLICT(slug) DO UPDATE SET nama=excluded.nama,driver=excluded.driver,
		 turso_url=excluded.turso_url,turso_token=excluded.turso_token,aktif=excluded.aktif`,
		t.Slug, t.Nama, t.Driver, t.TursoURL, t.TursoToken, aktif)
	return err
}

// seedDefaultTenant: daftarkan tenant "default" dari env lama supaya data existing tetap jalan.
func seedDefaultTenant(ctx context.Context) error {
	if usePG {
		return nil // PG single-tenant: tak perlu registry tenant
	}
	t, err := tenantLookup(ctx, "default")
	if err != nil {
		return err
	}
	if t != nil {
		return nil
	}
	row := tenantRow{Slug: "default", Nama: "Default", Driver: "sqlite", Aktif: true}
	if raw := os.Getenv("TURSO_DATABASE_URL"); raw != "" && os.Getenv("GOBILL_FORCE_SQLITE") != "1" {
		row.Driver = "turso"
		row.TursoURL = raw
		row.TursoToken = os.Getenv("TURSO_AUTH_TOKEN")
	}
	return tenantUpsert(ctx, row)
}

// createTenant: buat tenant baru + direktori/data DB-nya.
func createTenant(ctx context.Context, slug, nama, driver, tursoURL, tursoToken string) (*tenantRow, error) {
	slug = strings.TrimSpace(strings.ToLower(slug))
	nama = strings.TrimSpace(nama)
	driver = strings.TrimSpace(strings.ToLower(driver))
	if !tenantSlug.MatchString(slug) {
		return nil, fmt.Errorf("slug tidak valid (a-z0-9_- maks 32)")
	}
	if driver == "" {
		driver = "sqlite"
	}
	if driver != "sqlite" && driver != "turso" {
		return nil, fmt.Errorf("driver harus sqlite atau turso")
	}
	if driver == "turso" && (tursoURL == "" || tursoToken == "") {
		return nil, fmt.Errorf("turso_url dan turso_token wajib untuk driver turso")
	}
	t := tenantRow{Slug: slug, Nama: nama, Driver: driver, TursoURL: tursoURL, TursoToken: tursoToken, Aktif: true}
	if err := tenantUpsert(ctx, t); err != nil {
		return nil, err
	}
	// Buka & init DB tenant baru sekarang (bikin file DB / cek turso).
	if _, err := openTenantConn(ctx, slug); err != nil {
		return nil, err
	}
	return &t, nil
}

// listTenants: daftar tenant dari control DB.
func listTenants(ctx context.Context) ([]tenantRow, error) {
	if controlTurso != nil {
		rows, err := tursoQueryAll(ctx, controlTurso, "SELECT slug,nama,driver,turso_url,aktif,created_at FROM tenants ORDER BY slug")
		if err != nil {
			return nil, err
		}
		out := []tenantRow{}
		for _, r := range rows {
			out = append(out, tenantRow{
				Slug:     toStr(r["slug"]),
				Nama:     toStr(r["nama"]),
				Driver:   toStr(r["driver"]),
				TursoURL: toStr(r["turso_url"]),
				Aktif:    toInt64(r["aktif"]) != 0,
			})
		}
		return out, nil
	}
	if controlDB == nil {
		return nil, fmt.Errorf("control DB belum siap")
	}
	rows, err := controlDB.QueryContext(ctx, "SELECT slug,nama,driver,turso_url,aktif,created_at FROM tenants ORDER BY slug")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []tenantRow{}
	for rows.Next() {
		var t tenantRow
		var aktif int
		var created string
		if err := rows.Scan(&t.Slug, &t.Nama, &t.Driver, &t.TursoURL, &aktif, &created); err != nil {
			return nil, err
		}
		t.Aktif = aktif != 0
		_ = created
		out = append(out, t)
	}
	return out, rows.Err()
}

// ---------- koneksi per tenant ----------

func openTenantConn(ctx context.Context, slug string) (*dbConn, error) {
	slug = strings.TrimSpace(strings.ToLower(slug))
	if slug == "" {
		slug = "default"
	}
	if !tenantSlug.MatchString(slug) {
		return nil, fmt.Errorf("slug tenant tidak valid")
	}

	tenantMu.Lock()
	if c := tenantMap[slug]; c != nil {
		tenantMu.Unlock()
		return c, nil
	}
	tenantMu.Unlock()

	if slug == "default" && defaultConn != nil {
		return defaultConn, nil
	}
	if usePG {
		return nil, fmt.Errorf("driver PG belum mendukung multi-tenant")
	}

	t, err := tenantLookup(ctx, slug)
	if err != nil {
		return nil, err
	}
	if slug != "default" && t == nil {
		return nil, fmt.Errorf("tenant tidak terdaftar")
	}
	if t != nil && !t.Aktif {
		return nil, fmt.Errorf("tenant nonaktif")
	}

	c := &dbConn{slug: slug}
	if t != nil && t.Driver == "turso" && t.TursoURL != "" && t.TursoToken != "" {
		c.tursoURL = tursoBaseURL(t.TursoURL)
		c.tursoToken = t.TursoToken
		if err := tursoHealth(ctx, c); err != nil {
			return nil, fmt.Errorf("turso tenant %s tidak terjangkau: %w", slug, err)
		}
	} else {
		// Default: kompatibel dengan path lama data/gobill.sqlite bila sudah ada.
		path := filepath.Join(cwd(), "data", "tenants", slug, "gobill.sqlite")
		if slug == "default" {
			legacy := filepath.Join(cwd(), "data", "gobill.sqlite")
			if _, err := os.Stat(legacy); err == nil {
				path = legacy
			}
		}
		dir := filepath.Dir(path)
		if err := os.MkdirAll(dir, 0o755); err != nil {
			return nil, err
		}
		db, err := sql.Open("sqlite", "file:"+path+"?_pragma=journal_mode(WAL)&_pragma=foreign_keys(1)&_pragma=busy_timeout(5000)&_pragma=case_sensitive_like(0)")
		if err != nil {
			return nil, err
		}
		db.SetMaxOpenConns(1)
		if _, err := db.ExecContext(ctx, "PRAGMA journal_mode = WAL;"); err != nil {
			db.Close()
			return nil, err
		}
		if _, err := db.ExecContext(ctx, "PRAGMA foreign_keys = ON;"); err != nil {
			db.Close()
			return nil, err
		}
		c.sqlite = db
	}

	// initDb sekali saat koneksi baru dibuka (schema, seed settings/user)
	if err := initDb(ctxWithConn(ctx, c)); err != nil {
		return nil, fmt.Errorf("initDb tenant %s: %w", slug, err)
	}

	tenantMu.Lock()
	tenantMap[slug] = c
	tenantMu.Unlock()
	if slug == "default" {
		defaultConn = c
	}
	log.Printf("[tenant] DB siap: %s", slug)
	return c, nil
}

// ctxTenantSlug: slug tenant aktif dari context request (default "default").
func ctxTenantSlug(ctx context.Context) string {
	if c := connFromCtx(ctx); c != nil && c.slug != "" {
		return c.slug
	}
	return "default"
}

// resolveTenantSlug: X-Tenant-ID -> subdomain -> env GOBILL_DEFAULT_TENANT -> "default".
func resolveTenantSlug(r *http.Request) string {
	if hdr := strings.TrimSpace(r.Header.Get("X-Tenant-ID")); hdr != "" {
		return strings.ToLower(hdr)
	}
	host := r.Host
	if i := strings.Index(host, ":"); i >= 0 {
		host = host[:i]
	}
	// IP / localhost: jangan anggap oktet sebagai subdomain tenant.
	if host == "localhost" || net.ParseIP(host) != nil {
		if d := strings.TrimSpace(os.Getenv("GOBILL_DEFAULT_TENANT")); d != "" {
			return strings.ToLower(d)
		}
		return "default"
	}
	parts := strings.Split(host, ".")
	if len(parts) > 2 {
		sub := strings.ToLower(parts[0])
		if sub != "www" && sub != "app" {
			return sub
		}
	}
	if d := strings.TrimSpace(os.Getenv("GOBILL_DEFAULT_TENANT")); d != "" {
		return strings.ToLower(d)
	}
	return "default"
}

// tenantMiddleware: resolve tenant -> buka koneksi -> simpan di context request.
func tenantMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		ctx := r.Context()
		slug := resolveTenantSlug(r)
		// Cookie lintas-tenant: abaikan sesi jika tenant_id di token beda dengan slug request.
		if u := getCurrentUser(r); u != nil && u.TenantID != "" && u.TenantID != slug {
			clearSessionCookie(w)
		}
		c, err := openTenantConn(ctx, slug)
		if err != nil {
			fail(w, 404, "Tenant tidak ditemukan atau nonaktif.")
			return
		}
		next.ServeHTTP(w, r.WithContext(ctxWithConn(ctx, c)))
	})
}
