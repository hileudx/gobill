package main

import (
	"bufio"
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"time"
)

func cwd() string { d, _ := os.Getwd(); return d }

func loadDotEnv() {
	f, err := os.Open(filepath.Join(cwd(), ".env"))
	if err != nil {
		return
	}
	defer f.Close()
	sc := bufio.NewScanner(f)
	for sc.Scan() {
		line := strings.TrimSpace(sc.Text())
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		k, v, ok := strings.Cut(line, "=")
		if !ok {
			continue
		}
		k = strings.TrimSpace(k)
		v = strings.TrimSpace(v)
		if len(v) >= 2 && ((v[0] == '"' && v[len(v)-1] == '"') || (v[0] == '\'' && v[len(v)-1] == '\'')) {
			v = v[1 : len(v)-1]
		}
		if _, exists := os.LookupEnv(k); !exists {
			os.Setenv(k, v)
		}
	}
}

type SessionUser struct {
	ID             int64           `json:"id"`
	Username       string          `json:"username"`
	Name           string          `json:"name"`
	Role           string          `json:"role"`
	Permissions    map[string]bool `json:"-"`
	SessionVersion int64           `json:"-"`
}

const cookieName = "gobill_session"

func sessionSecret() string {
	s := os.Getenv("SESSION_SECRET")
	if strings.TrimSpace(s) == "" {
		log.Fatalf("SESSION_SECRET wajib diisi (minimal 16 karakter). Server berhenti.")
	}
	if len(s) < 16 {
		log.Fatalf("SESSION_SECRET terlalu pendek (minimal 16 karakter). Server berhenti.")
	}
	return s
}
func signPayload(p string) string {
	h := hmac.New(sha256.New, []byte(sessionSecret()))
	h.Write([]byte(p))
	return hex.EncodeToString(h.Sum(nil))
}
func createSessionToken(u SessionUser) string {
	payloadObj := map[string]any{"user": u, "exp": time.Now().Add(7 * 24 * time.Hour).UnixMilli(), "sv": u.SessionVersion}
	b, _ := json.Marshal(payloadObj)
	payload := base64.RawURLEncoding.EncodeToString(b)
	return payload + "." + signPayload(payload)
}
func verifySessionToken(tok string) *SessionUser {
	if tok == "" {
		return nil
	}
	parts := strings.SplitN(tok, ".", 2)
	if len(parts) != 2 || parts[0] == "" || parts[1] == "" {
		return nil
	}
	expected := signPayload(parts[0])
	if !hmac.Equal([]byte(parts[1]), []byte(expected)) {
		return nil
	}
	raw, err := base64.RawURLEncoding.DecodeString(parts[0])
	if err != nil {
		return nil
	}
	var data struct {
		User SessionUser `json:"user"`
		Exp  int64       `json:"exp"`
		SV   int64       `json:"sv"`
	}
	if json.Unmarshal(raw, &data) != nil {
		return nil
	}
	if data.Exp == 0 || data.Exp < time.Now().UnixMilli() {
		return nil
	}
	data.User.SessionVersion = data.SV
	return &data.User
}
func getCurrentUser(r *http.Request) *SessionUser {
	c, err := r.Cookie(cookieName)
	if err != nil {
		return nil
	}
	return verifySessionToken(c.Value)
}

type sessionLookupStatus int

const (
	sessionLookupOK sessionLookupStatus = iota
	sessionLookupUnauthenticated
	sessionLookupUnavailable
)

func freshUserState(ctx context.Context, r *http.Request) (*SessionUser, sessionLookupStatus) {
	u := getCurrentUser(r)
	if u == nil {
		return nil, sessionLookupUnauthenticated
	}
	row, err := queryOne(ctx, "SELECT id, username, name, role, permissions, session_version FROM users WHERE id = ?", u.ID)
	if err != nil {
		return nil, sessionLookupUnavailable
	}
	if row == nil || toStr(row["username"]) != u.Username || toInt64(row["session_version"]) != u.SessionVersion {
		return nil, sessionLookupUnauthenticated
	}
	role := toStr(row["role"])
	perms := parsePermissions(role, toStr(row["permissions"]))
	return &SessionUser{
		ID:             toInt64(row["id"]),
		Username:       toStr(row["username"]),
		Name:           toStr(row["name"]),
		Role:           role,
		Permissions:    perms,
		SessionVersion: toInt64(row["session_version"]),
	}, sessionLookupOK
}

func freshUser(ctx context.Context, r *http.Request) *SessionUser {
	u, status := freshUserState(ctx, r)
	if status != sessionLookupOK {
		return nil
	}
	return u
}
func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(v)
}
func fail(w http.ResponseWriter, status int, msg string) {
	writeJSON(w, status, map[string]any{"success": false, "message": msg})
}

// requireUser/Role menulis response & return nil bila gagal
func requireUser(w http.ResponseWriter, r *http.Request) *SessionUser {
	u, status := freshUserState(r.Context(), r)
	if status != sessionLookupOK {
		if status == sessionLookupUnavailable {
			fail(w, 503, "Server sibuk, silakan coba lagi.")
		} else {
			fail(w, 401, "Session habis. Silakan login ulang.")
		}
		return nil
	}
	return u
}

// ---------- Kemampuan per role (fleksibel, diatur dari menu Pengguna) ----------
//
// Capability registry: satu-satunya sumber kebenaran untuk permission.
//   roleKey      = key capability yang diizinkan untuk role tsb.
//   requiredKey  = key capability yang wajib ada agar endpoint boleh diakses.
//   registry     = daftar capability (key + label) untuk UI menu Pengguna.
// Super admin selalu lolos semua cek (hasCapability). Teknisi memakai
// default teknisi bila baris users.permissions kosong; admin memakai default
// admin. Ubah permissions per user dari menu Pengguna (kolom users.permissions,
// JSON array of capability keys).

type capabilityDef struct {
	Key   string `json:"key"`
	Label string `json:"label"`
}

var capabilityRegistry = []capabilityDef{
	{"dashboard", "Dashboard ringkasan"},
	{"customers.view", "Lihat pelanggan & detail"},
	{"customers.register", "Register pelanggan baru"},
	{"customers.edit", "Ubah pelanggan & isolir"},
	{"customers.delete", "Hapus pelanggan"},
	{"customers.import", "Impor pelanggan (CSV)"},
	{"invoices.view", "Lihat tagihan"},
	{"invoices.pay", "Terima pembayaran / lunasi tagihan"},
	{"invoices.mass", "Buat tagihan"},
	{"routers.view", "Lihat router"},
	{"routers.manage", "Tambah/ubah/hapus router"},
	{"packages.view", "Lihat paket"},
	{"packages.manage", "Tambah/ubah/hapus paket"},
	{"users.view", "Buka menu Pengguna"},
	{"users.manage", "Kelola pengguna & permission"},
	{"remote.customer", "Remote pelanggan (PPPoE)"},
	{"pppoe.view", "Lihat daftar secret PPPoE"},
	{"topologi.view", "Lihat topologi ODP"},
	{"topologi.manage", "Ubah topologi ODP"},
	{"unmanaged.view", "Lihat unmanaged device"},
	{"wa.send", "Kirim WA (tagihan/kwitansi/reminder)"},
	{"wa.settings", "Pengaturan WA"},
	{"wa.connect", "Sambungkan device (QR)"},
	{"wa.templates", "Template pesan WA"},
	{"wa.logs", "Log pengiriman WA"},
	{"wa.resend", "Kirim ulang pesan WA gagal"},
	{"wa.queue", "Proses antrean WA"},
	{"cron.view", "Lihat cron/scheduler"},
	{"cron.run", "Jalankan cron manual"},
	{"mikrotik.test", "Tes koneksi MikroTik"},
	{"olt.view", "Lihat daftar OLT"},
	{"olt.manage", "Tambah/ubah/hapus OLT"},
}

func capabilityLabels() map[string]string {
	m := map[string]string{}
	for _, c := range capabilityRegistry {
		m[c.Key] = c.Label
	}
	return m
}

var defaultPermsByRole = map[string][]string{
	"teknisi": {"dashboard", "customers.view", "customers.register", "invoices.view", "remote.customer", "pppoe.view", "topologi.view", "topologi.manage", "unmanaged.view"},
	"admin":   {"dashboard", "customers.view", "customers.register", "customers.edit", "customers.delete", "customers.import", "invoices.view", "invoices.pay", "invoices.mass", "routers.view", "routers.manage", "packages.view", "packages.manage", "remote.customer", "pppoe.view", "topologi.view", "topologi.manage", "unmanaged.view", "wa.send", "wa.settings", "wa.connect", "wa.templates", "wa.logs", "wa.resend", "wa.queue", "cron.view", "cron.run", "mikrotik.test", "olt.view", "olt.manage"},
}

func permissionDefs() []capabilityDef { return capabilityRegistry }

func validRoles() map[string]bool {
	return map[string]bool{"super_admin": true, "admin": true, "teknisi": true}
}

// parsePermissions: JSON array dari kolom users.permissions; kosong/null/invalid =
// default per role. "[]" berarti pengguna tidak memiliki permission apa pun.
func parsePermissions(role, raw string) map[string]bool {
	set := map[string]bool{}
	raw = strings.TrimSpace(raw)
	if raw == "" || raw == "null" {
		for _, k := range defaultPermsByRole[role] {
			set[k] = true
		}
		return set
	}
	var arr []string
	if json.Unmarshal([]byte(raw), &arr) == nil {
		labels := capabilityLabels()
		for _, k := range arr {
			if _, ok := labels[k]; ok {
				set[k] = true
			}
		}
		return set
	}
	for _, k := range defaultPermsByRole[role] {
		set[k] = true
	}
	return set
}

// hasCapability: super_admin selalu true; selain itu cek set permission user.
func hasCapability(u *SessionUser, key string) bool {
	if u == nil {
		return false
	}
	if u.Role == "super_admin" {
		return true
	}
	if u.Permissions == nil {
		return false
	}
	return u.Permissions[key]
}

// requireCap: seperti requireRole tapi berbasis capability.
func requireCap(w http.ResponseWriter, r *http.Request, key string) *SessionUser {
	u, status := freshUserState(r.Context(), r)
	if status != sessionLookupOK {
		if status == sessionLookupUnavailable {
			fail(w, 503, "Server sibuk, silakan coba lagi.")
		} else {
			fail(w, 401, "Session habis. Silakan login ulang.")
		}
		return nil
	}
	if !hasCapability(u, key) {
		fail(w, 403, "Akses ditolak.")
		return nil
	}
	return u
}

func requireRole(w http.ResponseWriter, r *http.Request, roles ...string) *SessionUser {
	u, status := freshUserState(r.Context(), r)
	if status != sessionLookupOK {
		if status == sessionLookupUnavailable {
			fail(w, 503, "Server sibuk, silakan coba lagi.")
		} else {
			fail(w, 401, "Session habis. Silakan login ulang.")
		}
		return nil
	}
	ok := false
	for _, ro := range roles {
		if u.Role == ro {
			ok = true
		}
	}
	if !ok {
		fail(w, 403, "Akses ditolak.")
		return nil
	}
	return u
}
func setSessionCookie(w http.ResponseWriter, r *http.Request, u SessionUser) {
	secure := os.Getenv("COOKIE_SECURE") == "true" || os.Getenv("COOKIE_SECURE") == "1"
	if os.Getenv("NODE_ENV") == "production" {
		secure = true
	}
	// X-Forwarded-Proto hanya dipercaya bila TRUST_PROXY=1 (proxy tepercaya di depan server).
	if !secure && os.Getenv("TRUST_PROXY") == "1" {
		proto := strings.TrimSpace(strings.Split(r.Header.Get("x-forwarded-proto"), ",")[0])
		secure = proto == "https"
	}
	http.SetCookie(w, &http.Cookie{Name: cookieName, Value: createSessionToken(u), Path: "/", HttpOnly: true, SameSite: http.SameSiteStrictMode, Secure: secure, MaxAge: 7 * 24 * 60 * 60})
}

// refreshSessionCookieAfterUpdate: setelah password/versi sesi berubah, terbitkan
// ulang cookie untuk sesi yang sedang aktif (sesi lama tetap tercabut).
func refreshSessionCookieAfterUpdate(ctx context.Context, w http.ResponseWriter, r *http.Request, userID int64) {
	row, err := queryOne(ctx, "SELECT id, username, name, role, session_version FROM users WHERE id=?", userID)
	if err != nil || row == nil {
		if err != nil {
			log.Printf("[auth] gagal memuat sesi terbaru user %d: %v", userID, err)
		}
		return
	}
	setSessionCookie(w, r, SessionUser{
		ID:             toInt64(row["id"]),
		Username:       toStr(row["username"]),
		Name:           toStr(row["name"]),
		Role:           toStr(row["role"]),
		SessionVersion: toInt64(row["session_version"]),
	})
}
func clearSessionCookie(w http.ResponseWriter) {
	http.SetCookie(w, &http.Cookie{Name: cookieName, Value: "", Path: "/", HttpOnly: true, SameSite: http.SameSiteStrictMode, MaxAge: -1})
}

// crypto persis crypto.ts
func encryptionKey() []byte { h := sha256.Sum256([]byte(sessionSecret())); return h[:] }
func legacyKey() []byte     { h := sha256.Sum256([]byte("gobill-forest-emerald-secret")); return h[:] }
func encryptPassword(pt string) string {
	if pt == "" {
		return ""
	}
	block, _ := aes.NewCipher(encryptionKey())
	iv := make([]byte, 16)
	rand.Read(iv)
	gcm, _ := cipher.NewGCMWithNonceSize(block, len(iv))
	ct := gcm.Seal(nil, iv, []byte(pt), nil)
	tag := ct[len(ct)-16:]
	enc := ct[:len(ct)-16]
	return hex.EncodeToString(iv) + ":" + hex.EncodeToString(tag) + ":" + hex.EncodeToString(enc)
}
func decryptGCM(key []byte, iv, tag, enc []byte) (string, error) {
	block, err := aes.NewCipher(key)
	if err != nil {
		return "", err
	}
	gcm, err := cipher.NewGCMWithNonceSize(block, len(iv))
	if err != nil {
		return "", err
	}
	full := append(append([]byte{}, enc...), tag...)
	pt, err := gcm.Open(nil, iv, full, nil)
	return string(pt), err
}
func decryptRouter(m map[string]any) map[string]any {
	if m == nil {
		return m
	}
	pw := toStr(m["api_password"])
	parts := strings.Split(pw, ":")
	if len(parts) == 3 {
		iv, e1 := hex.DecodeString(parts[0])
		tag, e2 := hex.DecodeString(parts[1])
		enc, e3 := hex.DecodeString(parts[2])
		if e1 == nil && e2 == nil && e3 == nil {
			for ki, key := range [][]byte{encryptionKey(), legacyKey()} {
				if dec, err := decryptGCM(key, iv, tag, enc); err == nil {
					out := make(map[string]any, len(m))
					for k, v := range m {
						out[k] = v
					}
					out["api_password"] = dec
					if ki == 1 {
						out["_pw_legacy_key"] = true // ditandai: caller menulis ulang dgn kunci baru
					}
					return out
				}
			}
			log.Printf("[crypto] Dekripsi api_password router gagal (kunci tidak cocok?) — router %v", m["id"])
		}
	}
	return m
}
func decryptRouters(rows []map[string]any) []map[string]any {
	for i := range rows {
		rows[i] = decryptRouter(rows[i])
	}
	return rows
}

// helpers persis helpers.ts
func rupiah(n any) string {
	f := toFloat(n)
	neg := f < 0
	if neg {
		f = -f
	}
	s := strconv.FormatInt(int64(f+0.5), 10) // TS toLocaleString truncates? pakai bulat
	// id-ID grouping '.'
	var out []string
	i := 0
	for len(s) > 0 {
		end := len(s)
		start := end - 3
		if start < 0 {
			start = 0
		}
		out = append([]string{s[start:end]}, out...)
		s = s[:start]
		i++
		_ = i
	}
	res := "Rp " + strings.Join(out, ".")
	if neg {
		res = "-" + res
	}
	return res
}

var nonDigit = regexp.MustCompile(`\D+`)

func waNormalizePhone(raw string) string {
	d := nonDigit.ReplaceAllString(raw, "")
	if strings.HasPrefix(d, "0") {
		d = "62" + d[1:]
	}
	if len(d) < 9 || len(d) > 16 {
		return ""
	}
	return d
}
func waRandomSalam(ctx context.Context) string {
	raw := getSetting(ctx, "wa_salam_list", "Halo\nHai\nAssalamualaikum")
	parts := regexp.MustCompile(`[\n,]`).Split(raw, -1)
	var list []string
	for _, p := range parts {
		p = strings.TrimSpace(p)
		if p != "" {
			list = append(list, p)
		}
	}
	if len(list) == 0 {
		list = []string{"Halo"}
	}
	return list[randIntn(len(list))]
}
func waRender(ctx context.Context, template string, data map[string]any) string {
	d := map[string]any{}
	for k, v := range data {
		d[k] = v
	}
	if _, ok := d["salam"]; !ok || toStr(d["salam"]) == "" {
		d["salam"] = waRandomSalam(ctx)
	}
	out := template
	for k, v := range d {
		out = strings.ReplaceAll(out, "{"+k+"}", fmt.Sprint(v))
	}
	return out
}
func waDefaultTpl(key string) string {
	switch key {
	case "wa_tpl_tagihan":
		return "Halo {nama}, tagihan internet GoBill periode {periode} sebesar {nominal} telah terbit (No: {nomor}). Mohon dibayar sebelum {jatuh_tempo}. Terima kasih."
	case "wa_tpl_aktivasi":
		return "Pelanggan yang terhormat,\nLayanan anda telah di Aktivasi\nNama : *{nama}*\nID : {ppp}\nSelamat menikmati layanan internet kami\nTerimakasih.\n_Pesan Otomatis Sistem_"
	case "wa_tpl_reminder":
		return "⚠️ *PENTING — HARI TERAKHIR* ⚠️\nHalo {nama}, pembayaran internet GoBill periode {periode} sebesar *{nominal}* (No: {nomor}) berbatas *{jatuh_tempo}*.\n\nAgar layanan internet Anda tidak terkena ISOLIR, mohon selesaikan pembayaran *HARI INI*.\n\nJika sudah dibayar, abaikan pesan ini. Terima kasih.\n_Pesan Otomatis Sistem_"
	default:
		return "Terima kasih {nama}, pembayaran {nominal} untuk periode {periode} (No: {nomor}) telah kami terima pada {tanggal_lunas}. Petugas: {admin}."
	}
}

const maxJSONBytes = 2 << 20 // 2 MB — semua payload JSON aplikasi jauh di bawah ini

func readJSON(r *http.Request) map[string]any {
	if r.Body != nil {
		r.Body = http.MaxBytesReader(nil, r.Body, maxJSONBytes)
	}
	b, _ := io.ReadAll(r.Body)
	m := map[string]any{}
	if len(b) > 0 {
		_ = json.Unmarshal(b, &m)
	}
	return m
}
func jStr(m map[string]any, k string) string {
	if v := m[k]; v != nil {
		return fmt.Sprint(v)
	}
	return ""
}
func jNum(m map[string]any, k string) float64 { return toFloat(m[k]) }
func jInt(m map[string]any, k string) int64   { return toInt64(m[k]) }
func jBool(m map[string]any, k string) bool {
	if b, ok := m[k].(bool); ok {
		return b
	}
	return toStr(m[k]) == "true" || toStr(m[k]) == "1"
}
func parseURL(s string) (*url.URL, error) { return url.Parse(s) }

// sameOriginURL: true bila link dan base identik scheme + host (SSRF guard unduhan QR).
func sameOriginURL(link, base string) bool {
	l, err1 := url.Parse(link)
	b, err2 := url.Parse(base)
	if err1 != nil || err2 != nil || l.Scheme == "" || b.Scheme == "" {
		return false
	}
	return strings.EqualFold(l.Scheme, b.Scheme) && strings.EqualFold(l.Host, b.Host)
}

func stripPasswords(rows []map[string]any) []map[string]any {
	out := make([]map[string]any, len(rows))
	for i, r := range rows {
		m := map[string]any{}
		for k, v := range r {
			if k != "api_password" && k != "password" {
				m[k] = v
			}
		}
		out[i] = m
	}
	return out
}
func emptySlice(rows []map[string]any) []map[string]any {
	if rows == nil {
		return []map[string]any{}
	}
	return rows
}

// randIntn kecil tanpa impor math/rand global terpisah
func randIntn(n int) int {
	if n <= 1 {
		return 0
	}
	b := make([]byte, 8)
	rand.Read(b)
	v := 0
	for _, c := range b {
		v = v*257 + int(c)
	}
	if v < 0 {
		v = -v
	}
	return v % n
}
