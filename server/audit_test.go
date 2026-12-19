package main

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"golang.org/x/crypto/bcrypt"
)

func TestTerbilang(t *testing.T) {
	cases := map[float64]string{
		0: "", 1: "satu", 10: "sepuluh", 11: "sebelas", 12: "dua belas",
		19: "sembilan belas", 20: "dua puluh", 21: "dua puluh satu",
		100: "seratus", 111: "seratus sebelas", 1000: "seribu",
		11000: "sebelas ribu", 150000: "seratus lima puluh ribu",
		1000000: "satu juta", 1234567: "satu juta dua ratus tiga puluh empat ribu lima ratus enam puluh tujuh",
	}
	for n, want := range cases {
		if got := terbilang(n); got != want {
			t.Errorf("terbilang(%v)=%q want %q", n, got, want)
		}
	}
}

func TestNumberedSkipsLiteral(t *testing.T) {
	s, vals := numbered("SELECT 'a?b' AS x, ? AS y, 'it''s ?' AS z, ?", []any{1, 2})
	want := "SELECT 'a?b' AS x, $1 AS y, 'it''s ?' AS z, $2"
	if s != want {
		t.Errorf("got %q want %q", s, want)
	}
	if len(vals) != 2 || vals[0] != 1 || vals[1] != 2 {
		t.Errorf("vals=%v", vals)
	}
}

func TestSameOriginURL(t *testing.T) {
	ok := [][2]string{{"http://127.0.0.1:3000/q/a.png", "http://127.0.0.1:3000"}}
	bad := [][2]string{
		{"http://127.0.0.1:3000.evil.com/a.png", "http://127.0.0.1:3000"},
		{"https://127.0.0.1:3000/a.png", "http://127.0.0.1:3000"},
		{"/relative.png", "http://127.0.0.1:3000"},
		{"", "http://x"},
	}
	for _, p := range ok {
		if !sameOriginURL(p[0], p[1]) {
			t.Errorf("should allow %q vs %q", p[0], p[1])
		}
	}
	for _, p := range bad {
		if sameOriginURL(p[0], p[1]) {
			t.Errorf("should reject %q vs %q", p[0], p[1])
		}
	}
}

func TestParsePermsBody(t *testing.T) {
	cases := []struct {
		name string
		body map[string]any
		want string
	}{
		{"omitted means default", map[string]any{}, ""},
		{"null means default", map[string]any{"permissions": nil}, ""},
		{"explicit empty means no permissions", map[string]any{"permissions": []any{}}, "[]"},
		{"valid keys are filtered and deduplicated", map[string]any{"permissions": []any{"dashboard", "unknown.key", "dashboard", "users.manage"}}, `["dashboard","users.manage"]`},
	}
	for _, tc := range cases {
		got, err := parsePermsBody(tc.body)
		if err != nil {
			t.Fatalf("%s: unexpected error: %v", tc.name, err)
		}
		if got != tc.want {
			t.Errorf("%s: got %q want %q", tc.name, got, tc.want)
		}
	}
	if _, err := parsePermsBody(map[string]any{"permissions": "dashboard"}); err == nil {
		t.Error("non-array permissions should return an error")
	}
}

func TestCanManageRole(t *testing.T) {
	super := &SessionUser{Role: "super_admin"}
	admin := &SessionUser{Role: "admin"}
	if !canManageRole(super, "super_admin") {
		t.Error("super_admin should be able to manage super_admin")
	}
	if canManageRole(admin, "super_admin") {
		t.Error("admin must not be able to manage super_admin")
	}
	if !canManageRole(admin, "admin") || !canManageRole(admin, "teknisi") {
		t.Error("admin should be able to manage non-super_admin roles")
	}
}

func TestPppSecretActivateArgs(t *testing.T) {
	withProfile := pppSecretActivateArgs("*1", "paket-50mbps")
	wantWith := []string{"/ppp/secret/set", "=.id=*1", "=disabled=no", "=profile=paket-50mbps"}
	if len(withProfile) != len(wantWith) {
		t.Fatalf("got %v want %v", withProfile, wantWith)
	}
	for i := range wantWith {
		if withProfile[i] != wantWith[i] {
			t.Errorf("arg %d: got %q want %q", i, withProfile[i], wantWith[i])
		}
	}
	withoutProfile := pppSecretActivateArgs("*2", "  ")
	for _, a := range withoutProfile {
		if len(a) >= len("=profile=") && a[:len("=profile=")] == "=profile=" {
			t.Errorf("empty profile must not overwrite existing profile: %v", withoutProfile)
		}
	}
}

func TestCanForceUnmanagedRefresh(t *testing.T) {
	if canForceUnmanagedRefresh(nil) {
		t.Error("nil user must not force refresh")
	}
	viewer := &SessionUser{Role: "teknisi", Permissions: map[string]bool{"unmanaged.view": true}}
	if canForceUnmanagedRefresh(viewer) {
		t.Error("user without routers.manage must not force refresh")
	}
	manager := &SessionUser{Role: "admin", Permissions: map[string]bool{"unmanaged.view": true, "routers.manage": true}}
	if !canForceUnmanagedRefresh(manager) {
		t.Error("user with routers.manage should be able to force refresh")
	}
	super := &SessionUser{Role: "super_admin"}
	if !canForceUnmanagedRefresh(super) {
		t.Error("super_admin should be able to force refresh")
	}
}

func TestMassInvoiceNomorCandidates(t *testing.T) {
	c := massInvoiceNomorCandidates("INV-202612-1")
	if len(c) != 99 || c[0] != "INV-202612-1" || c[1] != "INV-202612-1-2" || c[98] != "INV-202612-1-99" {
		t.Fatalf("unexpected candidates: len=%d first=%q second=%q last=%q", len(c), c[0], c[1], c[98])
	}
}

func setupMassInvoiceTestDB(t *testing.T) {
	t.Helper()
	oldSQLite, oldPG, oldTursoURL, oldTursoToken := sqlite, usePG, tursoURL, tursoToken
	t.Cleanup(func() {
		sqlite, usePG, tursoURL, tursoToken = oldSQLite, oldPG, oldTursoURL, oldTursoToken
	})
	db, err := sql.Open("sqlite", ":memory:")
	if err != nil {
		t.Fatal(err)
	}
	db.SetMaxOpenConns(1)
	t.Cleanup(func() { _ = db.Close() })
	sqlite, usePG, tursoURL, tursoToken = db, false, "", ""
	stmts := []string{
		`CREATE TABLE invoices (
			id INTEGER PRIMARY KEY AUTOINCREMENT, nomor_tagihan TEXT NOT NULL UNIQUE,
			customer_id INTEGER NOT NULL, periode_bulan TEXT NOT NULL,
			total_tagihan REAL NOT NULL DEFAULT 0, tanggal_dibuat TEXT, batas_bayar TEXT,
			tanggal_lunas TEXT, status TEXT NOT NULL DEFAULT 'unpaid'
		)`,
		`CREATE UNIQUE INDEX uq_invoices_customer_periode ON invoices(customer_id, periode_bulan)`,
		`CREATE TABLE wa_queue (
			id INTEGER PRIMARY KEY AUTOINCREMENT, customer_id INTEGER, tipe TEXT, target TEXT, pesan TEXT,
			status TEXT NOT NULL DEFAULT 'pending', attempts INTEGER NOT NULL DEFAULT 0, respon TEXT,
			scheduled_at TEXT DEFAULT (datetime('now','localtime')), sent_at TEXT,
			created_at TEXT DEFAULT (datetime('now','localtime'))
		)`,
	}
	for _, s := range stmts {
		if _, err := db.Exec(s); err != nil {
			t.Fatal(err)
		}
	}
}

func TestInsertMassInvoiceAndQueueWA(t *testing.T) {
	setupMassInvoiceTestDB(t)
	ctx := context.Background()
	// Nomor dasar sudah dipakai pelanggan lain: harus jatuh ke sufiks -2.
	if _, err := queryExec(ctx, "INSERT INTO invoices (nomor_tagihan,customer_id,periode_bulan,total_tagihan,tanggal_dibuat,batas_bayar,status) VALUES (?,?,?,?,datetime('now','localtime'),?,'unpaid')", "INV-202612-1", 99, "2026-12", 50000, "2026-12-11"); err != nil {
		t.Fatal(err)
	}
	nomor, made, err := insertMassInvoice(ctx, 1, "2026-12", "INV-202612-1", 100000, "2026-12-11")
	if err != nil || !made || nomor != "INV-202612-1-2" {
		t.Fatalf("got nomor=%q made=%v err=%v", nomor, made, err)
	}
	// Pelanggan sudah punya tagihan periode ini: tidak boleh dibuat lagi.
	nomor2, made2, err := insertMassInvoice(ctx, 1, "2026-12", "INV-202612-1", 100000, "2026-12-11")
	if err != nil || made2 || nomor2 != "" {
		t.Fatalf("duplicate period should not create invoice: nomor=%q made=%v err=%v", nomor2, made2, err)
	}
	row, err := queryOne(ctx, "SELECT COUNT(*) AS c FROM invoices WHERE customer_id=?", int64(1))
	if err != nil || toInt64(row["c"]) != 1 {
		t.Fatalf("invoice count for customer 1 = %v err=%v", row, err)
	}
	// Tagihan tersimpan + antrean WA hanya sekali.
	dup, err := queueMassInvoiceWA(ctx, 1, "628123", "Tagihan INV-202612-1-2 jatuh tempo", "INV-202612-1-2")
	if err != nil || dup {
		t.Fatalf("first queue: dup=%v err=%v", dup, err)
	}
	dup2, err := queueMassInvoiceWA(ctx, 1, "628123", "Tagihan INV-202612-1-2 lagi", "INV-202612-1-2")
	if err != nil || !dup2 {
		t.Fatalf("second queue should be duplicate: dup=%v err=%v", dup2, err)
	}
	qrow, err := queryOne(ctx, "SELECT COUNT(*) AS c FROM wa_queue WHERE customer_id=?", int64(1))
	if err != nil || toInt64(qrow["c"]) != 1 {
		t.Fatalf("wa_queue count for customer 1 = %v err=%v", qrow, err)
	}
}

func TestDetectImageExtAndReadImageUpload(t *testing.T) {
	png := []byte("\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR")
	jpg := []byte{0xff, 0xd8, 0xff, 0xe0}
	gif := []byte("GIF89a\x01\x00\x01\x00")
	webp := append([]byte("RIFF\x24\x00\x00\x00WEBP"), []byte("VP8 ")...)
	cases := []struct {
		name string
		data []byte
		want string
	}{
		{"png", png, "png"},
		{"jpg", jpg, "jpg"},
		{"gif", gif, "gif"},
		{"webp", webp, "webp"},
		{"html", []byte("<html><script>alert(1)</script>"), ""},
		{"fake png prefix", []byte("\x89Pnot-a-png"), ""},
	}
	for _, tc := range cases {
		if got := detectImageExt(tc.data); got != tc.want {
			t.Errorf("%s: detectImageExt=%q want %q", tc.name, got, tc.want)
		}
	}
	buf, ext, err := readImageUpload(bytes.NewReader(png), maxImageUploadBytes)
	if err != nil || ext != "png" || !bytes.Equal(buf, png) {
		t.Fatalf("valid upload: ext=%q len=%d err=%v", ext, len(buf), err)
	}
	if _, _, err := readImageUpload(bytes.NewReader([]byte("<html>")), maxImageUploadBytes); !errors.Is(err, errImageFormat) {
		t.Errorf("non-image content should be rejected, got err=%v", err)
	}
	if _, _, err := readImageUpload(bytes.NewReader([]byte("12345")), 4); !errors.Is(err, errImageTooLarge) {
		t.Errorf("oversize should be rejected, got err=%v", err)
	}
}

func TestSaveUploadRejectsInvalidContent(t *testing.T) {
	if _, err := saveUpload("rumah/x.jpg", []byte("<html><script>alert(1)</script>")); err == nil {
		t.Error("HTML content with .jpg extension must be rejected")
	}
	if _, err := saveUpload("rumah/x.png", []byte{0xff, 0xd8, 0xff, 0xe0}); err == nil {
		t.Error("extension/content mismatch must be rejected")
	}
}

func TestAssetContentType(t *testing.T) {
	cases := []struct {
		name       string
		wantMime   string
		wantInline bool
	}{
		{"foto.webp", "image/webp", true},
		{"foto.JPG", "image/jpeg", true},
		{"logo.png", "image/png", true},
		{"evil.svg", "application/octet-stream", false},
		{"evil.html", "application/octet-stream", false},
		{"doc.pdf", "application/octet-stream", false},
	}
	for _, tc := range cases {
		gotMime, gotInline := assetContentType(tc.name)
		if gotMime != tc.wantMime || gotInline != tc.wantInline {
			t.Errorf("%s: got (%q,%v) want (%q,%v)", tc.name, gotMime, gotInline, tc.wantMime, tc.wantInline)
		}
	}
}

type fakeRosPpp struct {
	commFn func(cmd string, params map[string]string, keys []string) ([]map[string]any, error)
	talkFn func(words []string) ([]map[string]any, error)
}

func (f fakeRosPpp) comm(cmd string, params map[string]string, keys []string) ([]map[string]any, error) {
	return f.commFn(cmd, params, keys)
}
func (f fakeRosPpp) talk(words []string) ([]map[string]any, error) { return f.talkFn(words) }

func TestDisablePppSecretForIsolir(t *testing.T) {
	var setID string
	api := fakeRosPpp{
		commFn: func(cmd string, params map[string]string, keys []string) ([]map[string]any, error) {
			if cmd != "/ppp/secret/print" || params["?name"] != "user1" {
				t.Fatalf("unexpected comm: %s %v", cmd, params)
			}
			return []map[string]any{{"name": "user1", ".id": "*1"}, {"!done": true}}, nil
		},
		talkFn: func(words []string) ([]map[string]any, error) {
			setID = words[1]
			return []map[string]any{{"!done": true}}, nil
		},
	}
	if err := disablePppSecretForIsolir(api, "user1"); err != nil {
		t.Fatalf("disable succeeded but got err=%v", err)
	}
	if setID != "=.id=*1" {
		t.Fatalf("set command used id %q", setID)
	}

	if err := disablePppSecretForIsolir(api, " "); err == nil {
		t.Error("empty pppoe must fail")
	}

	notFound := fakeRosPpp{
		commFn: func(string, map[string]string, []string) ([]map[string]any, error) {
			return []map[string]any{{"!done": true}}, nil
		},
		talkFn: func([]string) ([]map[string]any, error) {
			t.Fatal("talk must not be called when secret is not found")
			return nil, nil
		},
	}
	if err := disablePppSecretForIsolir(notFound, "user1"); err == nil {
		t.Error("missing secret must fail")
	}

	printTrap := fakeRosPpp{
		commFn: func(string, map[string]string, []string) ([]map[string]any, error) {
			return []map[string]any{{"!trap": true, "message": "no permission"}}, nil
		},
		talkFn: func([]string) ([]map[string]any, error) {
			t.Fatal("talk must not be called when print traps")
			return nil, nil
		},
	}
	if err := disablePppSecretForIsolir(printTrap, "user1"); err == nil {
		t.Error("print trap must fail")
	}

	setTrap := fakeRosPpp{
		commFn: func(string, map[string]string, []string) ([]map[string]any, error) {
			return []map[string]any{{"name": "user1", ".id": "*1"}}, nil
		},
		talkFn: func([]string) ([]map[string]any, error) {
			return []map[string]any{{"!trap": true, "message": "device busy"}}, nil
		},
	}
	if err := disablePppSecretForIsolir(setTrap, "user1"); err == nil {
		t.Error("set trap must fail")
	}

	commErr := fakeRosPpp{
		commFn: func(string, map[string]string, []string) ([]map[string]any, error) {
			return nil, errors.New("connection reset")
		},
		talkFn: func([]string) ([]map[string]any, error) { return nil, nil },
	}
	if err := disablePppSecretForIsolir(commErr, "user1"); err == nil {
		t.Error("comm transport error must fail")
	}

	setErr := fakeRosPpp{
		commFn: func(string, map[string]string, []string) ([]map[string]any, error) {
			return []map[string]any{{"name": "user1", ".id": "*1"}}, nil
		},
		talkFn: func([]string) ([]map[string]any, error) {
			return nil, errors.New("connection reset")
		},
	}
	if err := disablePppSecretForIsolir(setErr, "user1"); err == nil {
		t.Error("set transport error must fail")
	}
}

func TestKickPppActive(t *testing.T) {
	var removed []string
	api := fakeRosPpp{
		commFn: func(cmd string, params map[string]string, keys []string) ([]map[string]any, error) {
			return []map[string]any{
				{"name": "user1", ".id": "*a"},
				{"name": "other", ".id": "*b"},
				{"name": "user1", ".id": "*c"},
			}, nil
		},
		talkFn: func(words []string) ([]map[string]any, error) {
			removed = append(removed, words[1])
			return []map[string]any{{"!done": true}}, nil
		},
	}
	if err := kickPppActive(api, "user1"); err != nil {
		t.Fatalf("kick failed: %v", err)
	}
	if len(removed) != 2 || removed[0] != "=.id=*a" || removed[1] != "=.id=*c" {
		t.Fatalf("removed sessions = %v", removed)
	}

	trapAPI := fakeRosPpp{
		commFn: func(string, map[string]string, []string) ([]map[string]any, error) {
			return []map[string]any{{"!trap": true, "message": "no permission"}}, nil
		},
		talkFn: func([]string) ([]map[string]any, error) { return nil, nil },
	}
	if err := kickPppActive(trapAPI, "user1"); err == nil {
		t.Error("active print trap must fail")
	}

	removeTrap := fakeRosPpp{
		commFn: func(string, map[string]string, []string) ([]map[string]any, error) {
			return []map[string]any{{"name": "user1", ".id": "*a"}}, nil
		},
		talkFn: func([]string) ([]map[string]any, error) {
			return []map[string]any{{"!trap": true, "message": "busy"}}, nil
		},
	}
	if err := kickPppActive(removeTrap, "user1"); err == nil {
		t.Error("active remove trap must fail")
	}
}

func setupWaQueueTestDB(t *testing.T, waURL string) {
	t.Helper()
	oldSQLite, oldPG, oldTursoURL, oldTursoToken := sqlite, usePG, tursoURL, tursoToken
	t.Cleanup(func() {
		sqlite, usePG, tursoURL, tursoToken = oldSQLite, oldPG, oldTursoURL, oldTursoToken
	})
	db, err := sql.Open("sqlite", ":memory:")
	if err != nil {
		t.Fatal(err)
	}
	db.SetMaxOpenConns(1)
	t.Cleanup(func() { _ = db.Close() })
	sqlite, usePG, tursoURL, tursoToken = db, false, "", ""
	stmts := []string{
		`CREATE TABLE settings (kunci TEXT PRIMARY KEY, nilai TEXT)`,
		`CREATE TABLE wa_queue (
			id INTEGER PRIMARY KEY AUTOINCREMENT, customer_id INTEGER, tipe TEXT, target TEXT, pesan TEXT,
			status TEXT NOT NULL DEFAULT 'pending', attempts INTEGER NOT NULL DEFAULT 0, respon TEXT,
			scheduled_at TEXT DEFAULT (datetime('now','localtime')), sent_at TEXT,
			created_at TEXT DEFAULT (datetime('now','localtime'))
		)`,
		`CREATE TABLE wa_logs (
			id INTEGER PRIMARY KEY AUTOINCREMENT, customer_id INTEGER, tipe TEXT, target TEXT, pesan TEXT, status TEXT,
			respon TEXT, created_at TEXT DEFAULT (datetime('now','localtime'))
		)`,
	}
	for _, s := range stmts {
		if _, err := db.Exec(s); err != nil {
			t.Fatal(err)
		}
	}
	for k, v := range map[string]string{
		"wa_enabled":      "1",
		"wa_api_url":      waURL,
		"wa_delay_detik":  "0",
		"wa_jitter_detik": "0",
		"wa_max_per_run":  "20",
	} {
		if _, err := db.Exec("INSERT INTO settings (kunci,nilai) VALUES (?,?)", k, v); err != nil {
			t.Fatal(err)
		}
	}
}

func TestClaimWaQueueRowAtomic(t *testing.T) {
	setupWaQueueTestDB(t, "http://127.0.0.1:1")
	ctx := context.Background()
	insert := func(id int64, status, when string) {
		t.Helper()
		if _, err := queryExec(ctx, "INSERT INTO wa_queue (id,customer_id,tipe,target,pesan,status,scheduled_at) VALUES (?,1,'test','628123','halo',?,datetime('now','localtime',?))", id, status, when); err != nil {
			t.Fatal(err)
		}
	}
	insert(1, "pending", "-1 minute")
	insert(2, "pending", "+1 minute")
	insert(3, "sending", "-1 minute")
	insert(4, "sending", "+1 minute")

	cases := []struct {
		id   int64
		want bool
	}{
		{1, true},  // pending yang sudah jatuh jadwal
		{1, false}, // sudah diklaim proses lain
		{2, false}, // pending belum jadwal
		{3, true},  // klaim 'sending' basi melewati lease
		{3, false}, // sudah diklaim ulang
		{4, false}, // lease masih aktif
	}
	for _, tc := range cases {
		got, err := claimWaQueueRow(ctx, tc.id)
		if err != nil {
			t.Fatalf("claim id=%d: %v", tc.id, err)
		}
		if got != tc.want {
			t.Errorf("claim id=%d: got %v want %v", tc.id, got, tc.want)
		}
	}
}

func TestProcessWaQueueConcurrentRunsDoNotDuplicate(t *testing.T) {
	var sends atomic.Int32
	entered := make(chan struct{}, 4)
	release := make(chan struct{})
	var releaseOnce sync.Once
	unblock := func() { releaseOnce.Do(func() { close(release) }) }
	gw := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/send/message" {
			http.NotFound(w, r)
			return
		}
		sends.Add(1)
		entered <- struct{}{}
		<-release
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"code":"200","message":"ok"}`))
	}))
	defer gw.Close()
	defer unblock()

	setupWaQueueTestDB(t, gw.URL)
	ctx := context.Background()
	if _, err := queryExec(ctx, "INSERT INTO wa_queue (customer_id,tipe,target,pesan,status,scheduled_at) VALUES (1,'test','628123456789','halo','pending',datetime('now','localtime','-1 minute'))"); err != nil {
		t.Fatal(err)
	}

	type procResult struct {
		res queueResult
		err error
	}
	done := make(chan procResult, 1)
	go func() {
		res, err := processWaQueue(ctx, true)
		done <- procResult{res, err}
	}()

	select {
	case <-entered:
	case got := <-done:
		t.Fatalf("process ended before sending: res=%+v err=%v", got.res, got.err)
	case <-time.After(3 * time.Second):
		t.Fatal("timeout waiting for first send")
	}

	second := make(chan procResult, 1)
	go func() {
		res, err := processWaQueue(ctx, true)
		second <- procResult{res, err}
	}()
	select {
	case got := <-second:
		if got.err != nil {
			t.Fatalf("second process error: %v", got.err)
		}
		if !got.res.Skipped || got.res.Processed != 0 || got.res.Sent != 0 {
			t.Fatalf("second process should be skipped without processing: %+v", got.res)
		}
	case <-time.After(2 * time.Second):
		unblock()
		t.Fatal("second process did not return while first is running")
	}

	unblock()
	select {
	case got := <-done:
		if got.err != nil {
			t.Fatalf("first process error: %v", got.err)
		}
		if got.res.Sent != 1 || got.res.Processed != 1 || got.res.Failed != 0 {
			t.Fatalf("unexpected first result: %+v", got.res)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("timeout waiting for first process to finish")
	}
	if n := sends.Load(); n != 1 {
		t.Fatalf("gateway received %d sends, want 1", n)
	}
	row, err := queryOne(ctx, "SELECT status FROM wa_queue WHERE id=1")
	if err != nil || row == nil {
		t.Fatalf("query queue row: row=%v err=%v", row, err)
	}
	if status := toStr(row["status"]); status != "sent" {
		t.Fatalf("queue status=%q want sent", status)
	}
	logRow, err := queryOne(ctx, "SELECT COUNT(*) AS c FROM wa_logs")
	if err != nil || logRow == nil || toInt64(logRow["c"]) != 1 {
		t.Fatalf("wa_logs count=%v err=%v", logRow, err)
	}
}

func setupAuthTestDB(t *testing.T) {
	t.Helper()
	oldSQLite, oldPG, oldTursoURL, oldTursoToken := sqlite, usePG, tursoURL, tursoToken
	t.Cleanup(func() {
		sqlite, usePG, tursoURL, tursoToken = oldSQLite, oldPG, oldTursoURL, oldTursoToken
	})
	db, err := sql.Open("sqlite", ":memory:")
	if err != nil {
		t.Fatal(err)
	}
	db.SetMaxOpenConns(1)
	t.Cleanup(func() { _ = db.Close() })
	sqlite, usePG, tursoURL, tursoToken = db, false, "", ""
	if _, err := db.Exec(`CREATE TABLE users (
		id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT NOT NULL UNIQUE, password TEXT NOT NULL,
		name TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'super_admin' CHECK(role IN ('super_admin','admin','teknisi')),
		permissions TEXT NOT NULL DEFAULT '', session_version INTEGER NOT NULL DEFAULT 0
	)`); err != nil {
		t.Fatal(err)
	}
}

func TestSessionTokenSessionVersion(t *testing.T) {
	t.Setenv("SESSION_SECRET", "0123456789abcdef0123456789abcdef")
	u := SessionUser{ID: 7, Username: "alice", Name: "Alice", Role: "admin", SessionVersion: 4}
	got := verifySessionToken(createSessionToken(u))
	if got == nil || got.ID != 7 || got.Username != "alice" || got.SessionVersion != 4 {
		t.Fatalf("unexpected verified session: %+v", got)
	}
	// Token lama tanpa field sv tetap valid dengan versi 0.
	type legacyPayload struct {
		User SessionUser `json:"user"`
		Exp  int64       `json:"exp"`
	}
	b, _ := json.Marshal(legacyPayload{
		User: SessionUser{ID: 7, Username: "alice", Name: "Alice", Role: "admin"},
		Exp:  time.Now().Add(time.Hour).UnixMilli(),
	})
	payload := base64.RawURLEncoding.EncodeToString(b)
	legacy := verifySessionToken(payload + "." + signPayload(payload))
	if legacy == nil || legacy.SessionVersion != 0 {
		t.Fatalf("legacy token should verify with version 0: %+v", legacy)
	}
}

func TestLogoutRevokesSessionVersion(t *testing.T) {
	t.Setenv("SESSION_SECRET", "0123456789abcdef0123456789abcdef")
	setupAuthTestDB(t)
	ctx := context.Background()
	if _, err := queryExec(ctx, "INSERT INTO users (id,username,password,name,role,permissions) VALUES (1,'alice','x','Alice','admin','')"); err != nil {
		t.Fatal(err)
	}
	token0 := createSessionToken(SessionUser{ID: 1, Username: "alice", Role: "admin", SessionVersion: 0})
	req := httptest.NewRequest("GET", "/api/me", nil)
	req.AddCookie(&http.Cookie{Name: cookieName, Value: token0})
	if u, status := freshUserState(ctx, req); status != sessionLookupOK || u == nil || u.SessionVersion != 0 {
		t.Fatalf("initial token should be valid: u=%+v status=%v", u, status)
	}

	rec := httptest.NewRecorder()
	lreq := httptest.NewRequest("POST", "/api/auth/logout", nil)
	lreq.AddCookie(&http.Cookie{Name: cookieName, Value: token0})
	handleLogout(rec, lreq)
	if rec.Code != http.StatusOK {
		t.Fatalf("logout status=%d body=%s", rec.Code, rec.Body.String())
	}
	row, err := queryOne(ctx, "SELECT session_version FROM users WHERE id=1")
	if err != nil || toInt64(row["session_version"]) != 1 {
		t.Fatalf("session_version after logout=%v err=%v", row, err)
	}

	if _, status := freshUserState(ctx, req); status != sessionLookupUnauthenticated {
		t.Fatalf("old token should be rejected after logout, status=%v", status)
	}
	rec2 := httptest.NewRecorder()
	req2 := httptest.NewRequest("GET", "/api/me", nil)
	req2.AddCookie(&http.Cookie{Name: cookieName, Value: token0})
	if requireUser(rec2, req2) != nil || rec2.Code != http.StatusUnauthorized {
		t.Fatalf("revoked token should return 401, got code=%d body=%s", rec2.Code, rec2.Body.String())
	}

	token1 := createSessionToken(SessionUser{ID: 1, Username: "alice", Role: "admin", SessionVersion: 1})
	reqNew := httptest.NewRequest("GET", "/api/me", nil)
	reqNew.AddCookie(&http.Cookie{Name: cookieName, Value: token1})
	if u, status := freshUserState(ctx, reqNew); status != sessionLookupOK || u == nil {
		t.Fatalf("new token should be valid: u=%+v status=%v", u, status)
	}

	// Token lama yang sudah dicabut tidak boleh mencabut sesi baru saat logout ulang.
	rec3 := httptest.NewRecorder()
	lreqOld := httptest.NewRequest("POST", "/api/auth/logout", nil)
	lreqOld.AddCookie(&http.Cookie{Name: cookieName, Value: token0})
	handleLogout(rec3, lreqOld)
	row, _ = queryOne(ctx, "SELECT session_version FROM users WHERE id=1")
	if toInt64(row["session_version"]) != 1 {
		t.Fatalf("revoked token must not bump newer session_version: %v", row)
	}
}

func TestProfilePasswordRevokesOldTokenAndRefreshesCookie(t *testing.T) {
	t.Setenv("SESSION_SECRET", "0123456789abcdef0123456789abcdef")
	setupAuthTestDB(t)
	ctx := context.Background()
	hash, err := bcrypt.GenerateFromPassword([]byte("oldpass123"), bcrypt.MinCost)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := queryExec(ctx, "INSERT INTO users (id,username,password,name,role,permissions) VALUES (1,'alice',?,'Alice','admin','')", string(hash)); err != nil {
		t.Fatal(err)
	}
	oldToken := createSessionToken(SessionUser{ID: 1, Username: "alice", Name: "Alice", Role: "admin", SessionVersion: 0})
	body := `{"old_password":"oldpass123","new_password":"newpass456","confirm_password":"newpass456"}`
	req := httptest.NewRequest("POST", "/api/profile/password", bytes.NewBufferString(body))
	req.Header.Set("Content-Type", "application/json")
	req.AddCookie(&http.Cookie{Name: cookieName, Value: oldToken})
	rec := httptest.NewRecorder()
	handleProfilePassword(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("password change status=%d body=%s", rec.Code, rec.Body.String())
	}
	var freshCookie *http.Cookie
	for _, c := range rec.Result().Cookies() {
		if c.Name == cookieName {
			freshCookie = c
		}
	}
	if freshCookie == nil || freshCookie.Value == "" {
		t.Fatal("password change should issue refreshed session cookie")
	}
	newUser := verifySessionToken(freshCookie.Value)
	if newUser == nil || newUser.SessionVersion != 1 {
		t.Fatalf("fresh cookie should carry session_version=1: %+v", newUser)
	}
	reqFresh := httptest.NewRequest("GET", "/api/me", nil)
	reqFresh.AddCookie(&http.Cookie{Name: cookieName, Value: freshCookie.Value})
	if _, status := freshUserState(ctx, reqFresh); status != sessionLookupOK {
		t.Fatalf("fresh cookie should be accepted, status=%v", status)
	}
	reqOld := httptest.NewRequest("GET", "/api/me", nil)
	reqOld.AddCookie(&http.Cookie{Name: cookieName, Value: oldToken})
	if _, status := freshUserState(ctx, reqOld); status != sessionLookupUnauthenticated {
		t.Fatalf("old token should be rejected after password change, status=%v", status)
	}
}

func TestUsersPostPasswordResetRevokesTargetSessions(t *testing.T) {
	t.Setenv("SESSION_SECRET", "0123456789abcdef0123456789abcdef")
	setupAuthTestDB(t)
	ctx := context.Background()
	actorHash, _ := bcrypt.GenerateFromPassword([]byte("actorpass"), bcrypt.MinCost)
	if _, err := queryExec(ctx, "INSERT INTO users (id,username,password,name,role,permissions) VALUES (1,'root',?,'Root','super_admin','')", string(actorHash)); err != nil {
		t.Fatal(err)
	}
	if _, err := queryExec(ctx, "INSERT INTO users (id,username,password,name,role,permissions) VALUES (2,'target','x','Target','admin','')"); err != nil {
		t.Fatal(err)
	}
	actorToken := createSessionToken(SessionUser{ID: 1, Username: "root", Name: "Root", Role: "super_admin", SessionVersion: 0})
	targetToken := createSessionToken(SessionUser{ID: 2, Username: "target", Name: "Target", Role: "admin", SessionVersion: 0})
	body := `{"id":2,"username":"target","name":"Target","role":"admin","password":"newpass456","current_password":"actorpass"}`
	req := httptest.NewRequest("POST", "/api/users", bytes.NewBufferString(body))
	req.Header.Set("Content-Type", "application/json")
	req.AddCookie(&http.Cookie{Name: cookieName, Value: actorToken})
	rec := httptest.NewRecorder()
	handleUsersPost(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("user update status=%d body=%s", rec.Code, rec.Body.String())
	}
	row, err := queryOne(ctx, "SELECT session_version FROM users WHERE id=2")
	if err != nil || toInt64(row["session_version"]) != 1 {
		t.Fatalf("target session_version=%v err=%v", row, err)
	}
	reqTarget := httptest.NewRequest("GET", "/api/users/data", nil)
	reqTarget.AddCookie(&http.Cookie{Name: cookieName, Value: targetToken})
	if _, status := freshUserState(ctx, reqTarget); status != sessionLookupUnauthenticated {
		t.Fatalf("target old token should be revoked, status=%v", status)
	}
}

func TestLogoutReturnsErrorWhenRevocationFails(t *testing.T) {
	t.Setenv("SESSION_SECRET", "0123456789abcdef0123456789abcdef")
	setupAuthTestDB(t)
	ctx := context.Background()
	if _, err := queryExec(ctx, "INSERT INTO users (id,username,password,name,role,permissions) VALUES (1,'alice','x','Alice','admin','')"); err != nil {
		t.Fatal(err)
	}
	token := createSessionToken(SessionUser{ID: 1, Username: "alice", Role: "admin", SessionVersion: 0})
	if err := sqlite.Close(); err != nil {
		t.Fatal(err)
	}
	req := httptest.NewRequest("POST", "/api/auth/logout", nil)
	req.AddCookie(&http.Cookie{Name: cookieName, Value: token})
	rec := httptest.NewRecorder()
	handleLogout(rec, req)
	if rec.Code != http.StatusInternalServerError {
		t.Fatalf("logout should fail when DB update fails, status=%d body=%s", rec.Code, rec.Body.String())
	}
	for _, c := range rec.Result().Cookies() {
		if c.Name == cookieName && c.MaxAge < 0 {
			t.Fatal("failed logout should not clear session cookie before server revocation succeeds")
		}
	}
}

func TestGowaQrStatusDoesNotRegenerateQr(t *testing.T) {
	t.Setenv("SESSION_SECRET", "0123456789abcdef0123456789abcdef")
	setupAuthTestDB(t)
	ctx := context.Background()

	var loginCalls, statusCalls atomic.Int32
	gw := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		switch r.URL.Path {
		case "/devices/dev-1/status":
			statusCalls.Add(1)
			_, _ = w.Write([]byte(`{"code":"200","results":{"is_connected":false,"is_logged_in":false}}`))
		case "/devices/dev-1/login":
			loginCalls.Add(1)
			_, _ = w.Write([]byte(`{"code":"200","results":{"qr_link":"http://qr.example/abc","qr_duration":30,"is_logged_in":false}}`))
		default:
			http.NotFound(w, r)
		}
	}))
	defer gw.Close()

	if _, err := queryExec(ctx, `CREATE TABLE settings (kunci TEXT PRIMARY KEY, nilai TEXT)`); err != nil {
		t.Fatal(err)
	}
	for k, v := range map[string]string{"wa_api_url": gw.URL, "wa_device_id": "dev-1"} {
		if _, err := queryExec(ctx, "INSERT INTO settings (kunci,nilai) VALUES (?,?)", k, v); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := queryExec(ctx, "INSERT INTO users (id,username,password,name,role,permissions) VALUES (1,'root','x','Root','super_admin','')"); err != nil {
		t.Fatal(err)
	}
	token := createSessionToken(SessionUser{ID: 1, Username: "root", Name: "Root", Role: "super_admin", SessionVersion: 0})
	call := func(action string) (int, map[string]any) {
		req := httptest.NewRequest("GET", "/api/gowa_qr?action="+action, nil)
		req.AddCookie(&http.Cookie{Name: cookieName, Value: token})
		rec := httptest.NewRecorder()
		handleGowaQr(rec, req)
		var body map[string]any
		_ = json.Unmarshal(rec.Body.Bytes(), &body)
		return rec.Code, body
	}

	code, body := call("status")
	if code != http.StatusOK || body["success"] != true {
		t.Fatalf("status response code=%d body=%v", code, body)
	}
	if loginCalls.Load() != 0 {
		t.Fatalf("status poll called GOWA login %d times, want 0", loginCalls.Load())
	}
	if statusCalls.Load() != 1 {
		t.Fatalf("status poll called GOWA status %d times, want 1", statusCalls.Load())
	}
	if _, ok := body["status"].(map[string]any); !ok {
		t.Fatalf("status response missing status object: %v", body)
	}
	if _, exists := body["qr_image_url"]; exists {
		t.Fatalf("status response must not generate QR: %v", body)
	}

	code, body = call("start")
	if code != http.StatusOK || body["success"] != true {
		t.Fatalf("start response code=%d body=%v", code, body)
	}
	if loginCalls.Load() != 1 {
		t.Fatalf("start should call GOWA login once, got %d", loginCalls.Load())
	}
	if qr, _ := body["qr_image_url"].(string); qr == "" {
		t.Fatalf("start response should include qr_image_url: %v", body)
	}
}
