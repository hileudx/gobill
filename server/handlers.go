package main

import (
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/csv"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"mime/multipart"
	"net"
	"net/http"
	"net/http/httputil"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"reflect"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"golang.org/x/crypto/bcrypt"
)

var dummyHash, _ = bcrypt.GenerateFromPassword([]byte("gobill-dummy-password-bukan-asli"), bcrypt.DefaultCost)

// ---------- login rate limit (in-memory) ----------
type loginAttempts struct {
	sync.Mutex
	ips   map[string][]time.Time
	users map[string][]time.Time
}

var attempts = loginAttempts{ips: map[string][]time.Time{}, users: map[string][]time.Time{}}

func pruneTimes(v []time.Time) []time.Time {
	out := v[:0]
	cut := time.Now().Add(-15 * time.Minute)
	for _, t := range v {
		if t.After(cut) {
			out = append(out, t)
		}
	}
	return out
}

func attemptsOver(key string, isIP bool) bool {
	attempts.Lock()
	defer attempts.Unlock()
	if isIP {
		attempts.ips[key] = pruneTimes(attempts.ips[key])
		return len(attempts.ips[key]) >= 5
	}
	attempts.users[key] = pruneTimes(attempts.users[key])
	return len(attempts.users[key]) >= 5
}

func recordFail(ipKey, userKey string) {
	attempts.Lock()
	defer attempts.Unlock()
	attempts.ips[ipKey] = append(pruneTimes(attempts.ips[ipKey]), time.Now())
	attempts.users[userKey] = append(pruneTimes(attempts.users[userKey]), time.Now())
}

func clearAttempts(ipKey, userKey string) {
	attempts.Lock()
	defer attempts.Unlock()
	delete(attempts.ips, ipKey)
	delete(attempts.users, userKey)
}

func clientIP(r *http.Request) string {
	if os.Getenv("TRUST_PROXY") == "1" {
		if xff := r.Header.Get("x-forwarded-for"); xff != "" {
			return strings.TrimSpace(strings.Split(xff, ",")[0])
		}
	}
	if xr := strings.TrimSpace(r.Header.Get("x-real-ip")); xr != "" {
		return xr
	}
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return "unknown"
	}
	return host
}

func hashKey(s string) string {
	h := sha256.Sum256([]byte(s))
	return hex.EncodeToString(h[:8])
}

func randPppoe() string {
	return time.Now().Format("20060102150405")
}

func escapeLike(s string) string {
	r := strings.NewReplacer("\\", "\\\\", "%", "\\%", "_", "\\_")
	return r.Replace(s)
}

// waOwner: cari pelanggan lain yang nomor WhatsApp-nya sama (setelah dinormalisasi
// digit-saja, leading 0 -> 62). Return nama pelanggan bila ketemu.
func waOwner(ctx context.Context, phone string, excludeID int64) string {
	norm := waNormalizePhone(phone)
	if norm == "" {
		return ""
	}
	var rows []map[string]any
	if usePG {
		rows, _ = queryAll(ctx, "SELECT id, nama_pelanggan, whatsapp FROM customers WHERE id<>? AND whatsapp IS NOT NULL AND whatsapp<>''", excludeID)
	} else {
		rows, _ = queryAll(ctx, "SELECT id, nama_pelanggan, whatsapp FROM customers WHERE id<>? AND whatsapp IS NOT NULL AND whatsapp<>''", excludeID)
	}
	for _, row := range rows {
		if waNormalizePhone(toStr(row["whatsapp"])) == norm {
			return toStr(row["nama_pelanggan"])
		}
	}
	return ""
}

func acceptsHTML(r *http.Request) bool {
	return strings.Contains(r.Header.Get("Accept"), "text/html")
}

func okJSON(w http.ResponseWriter, msg string, extra map[string]any) {
	m := map[string]any{"success": true, "message": msg}
	for k, v := range extra {
		m[k] = v
	}
	writeJSON(w, 200, m)
}

func wantsHTML(r *http.Request) bool { return acceptsHTML(r) }

// ---------- Auth ----------

func handleLogin(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	ip := clientIP(r)
	ipKey := "ip:" + hashKey(ip+"|"+ip)
	ct := r.Header.Get("Content-Type")
	var username, password string
	if strings.Contains(ct, "application/x-www-form-urlencoded") || strings.Contains(ct, "multipart/form-data") {
		r.Body = http.MaxBytesReader(w, r.Body, 1<<20)
		_ = r.ParseMultipartForm(1 << 20)
		if r.MultipartForm != nil {
			defer r.MultipartForm.RemoveAll()
		}
		username = r.FormValue("username")
		password = r.FormValue("password")
	} else {
		m := readJSON(r)
		username = jStr(m, "username")
		password = jStr(m, "password")
	}
	username = strings.TrimSpace(username)
	userKey := "u:" + strings.ToLower(username)
	if attemptsOver(ipKey, true) {
		fail(w, 429, "Terlalu banyak percobaan login. Coba lagi 15 menit.")
		return
	}
	if attemptsOver(userKey, false) {
		fail(w, 429, "Terlalu banyak percobaan login untuk akun ini. Coba lagi 15 menit.")
		return
	}
	row, _ := queryOne(ctx, "SELECT * FROM users WHERE username=?", username)
	if row == nil {
		// samakan waktu respons: tetap jalankan bcrypt dummy utk user yang tidak ada
		_ = bcrypt.CompareHashAndPassword(dummyHash, []byte(password))
		recordFail(ipKey, userKey)
		fail(w, 401, "Username / password salah.")
		return
	}
	if bcrypt.CompareHashAndPassword([]byte(toStr(row["password"])), []byte(password)) != nil {
		recordFail(ipKey, userKey)
		fail(w, 401, "Username / password salah.")
		return
	}
	clearAttempts(ipKey, userKey)
	u := SessionUser{
		ID:             toInt64(row["id"]),
		Username:       toStr(row["username"]),
		Name:           toStr(row["name"]),
		Role:           toStr(row["role"]),
		SessionVersion: toInt64(row["session_version"]),
	}
	setSessionCookie(w, r, u)
	if acceptsHTML(r) {
		http.Redirect(w, r, "/dashboard", http.StatusFound)
		return
	}
	okJSON(w, "Login berhasil.", nil)
}

func handleLogout(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	if u := getCurrentUser(r); u != nil {
		// Naikkan versi sesi hanya bila token masih cocok dengan versi di DB;
		// token lama yang sudah dicabut tidak bisa mencabut sesi baru.
		if _, err := queryExec(ctx, "UPDATE users SET session_version=COALESCE(session_version,0)+1 WHERE id=? AND COALESCE(session_version,0)=?", u.ID, u.SessionVersion); err != nil {
			log.Printf("[auth] gagal mencabut sesi logout user %d: %v", u.ID, err)
			// Jangan hapus cookie/klaim sukses bila pencabutan token di server gagal;
			// UI akan menampilkan error dan pengguna bisa mencoba lagi.
			fail(w, 500, "Gagal logout. Silakan coba lagi.")
			return
		}
	}
	clearSessionCookie(w)
	if r.Method == http.MethodGet || acceptsHTML(r) {
		http.Redirect(w, r, "/login", http.StatusFound)
		return
	}
	okJSON(w, "Logout berhasil.", nil)
}

// ---------- multipart helpers ----------

const (
	maxImageUploadBytes  = 5 << 20
	maxCustomerFormBytes = maxImageUploadBytes + (1 << 20)
)

var (
	errImageFormat   = errors.New("Format foto rumah tidak valid (PNG/JPG/GIF/WebP).")
	errImageTooLarge = errors.New("Ukuran foto rumah maks 5 MB.")
)

func extOf(name string) string {
	e := strings.ToLower(path.Ext(name))
	return strings.TrimPrefix(e, ".")
}

func normalizeImageExt(e string) string {
	e = strings.TrimPrefix(strings.ToLower(strings.TrimSpace(e)), ".")
	if e == "jpeg" {
		return "jpg"
	}
	return e
}

func imageContentType(ext string) string {
	switch normalizeImageExt(ext) {
	case "png":
		return "image/png"
	case "jpg":
		return "image/jpeg"
	case "gif":
		return "image/gif"
	case "webp":
		return "image/webp"
	}
	return ""
}

func isImageExt(e string) bool {
	return imageContentType(e) != ""
}

func readUpload(r *http.Request, field string) (multipart.File, *multipart.FileHeader, bool) {
	f, fh, err := r.FormFile(field)
	if err != nil {
		return nil, nil, false
	}
	return f, fh, true
}

func readImageUpload(r io.Reader, maxBytes int64) ([]byte, string, error) {
	if maxBytes <= 0 {
		maxBytes = maxImageUploadBytes
	}
	buf, err := io.ReadAll(io.LimitReader(r, maxBytes+1))
	if err != nil {
		return nil, "", err
	}
	if int64(len(buf)) > maxBytes {
		return nil, "", errImageTooLarge
	}
	ext := detectImageExt(buf)
	if ext == "" {
		return nil, "", errImageFormat
	}
	return buf, ext, nil
}

func savePhoto(r *http.Request, field string, maxMB int64) (string, string) {
	// return url, errmsg
	f, _, ok := readUpload(r, field)
	if !ok {
		return "", ""
	}
	defer f.Close()
	buf, ext, err := readImageUpload(f, maxMB*1024*1024)
	if err != nil {
		switch {
		case errors.Is(err, errImageFormat):
			return "", "format"
		case errors.Is(err, errImageTooLarge):
			return "", "size"
		default:
			return "", "read"
		}
	}
	urlSaved, err := saveCustomerPhoto(buf, ext)
	if err != nil {
		return "", "save:" + err.Error()
	}
	return urlSaved, ""
}

func saveCustomerPhoto(buf []byte, ext string) (string, error) {
	ext = normalizeImageExt(ext)
	key := fmt.Sprintf("rumah/rumah-%d-%s.%s", time.Now().UnixMilli(), hashKey(fmt.Sprint(time.Now().UnixNano()))[:8], ext)
	return saveUpload(key, buf)
}

// ---------- Profile ----------

func handleProfilePassword(w http.ResponseWriter, r *http.Request) {
	u := requireUser(w, r)
	if u == nil {
		return
	}
	ctx := r.Context()
	m := readJSON(r)
	row, _ := queryOne(ctx, "SELECT * FROM users WHERE id=?", u.ID)
	if row == nil {
		fail(w, 401, "User tidak ditemukan.")
		return
	}
	if bcrypt.CompareHashAndPassword([]byte(toStr(row["password"])), []byte(jStr(m, "old_password"))) != nil {
		fail(w, 400, "Password lama tidak sesuai.")
		return
	}
	np := jStr(m, "new_password")
	if len(np) < 6 {
		fail(w, 400, "Password baru minimal 6 karakter.")
		return
	}
	if np != jStr(m, "confirm_password") {
		fail(w, 400, "Konfirmasi password baru tidak cocok.")
		return
	}
	h, herr := bcrypt.GenerateFromPassword([]byte(np), 10)
	if herr != nil {
		fail(w, 500, "Gagal memproses password.")
		return
	}
	if _, err := queryExec(ctx, "UPDATE users SET password=?, session_version=COALESCE(session_version,0)+1 WHERE id=?", string(h), u.ID); err != nil {
		fail(w, 500, "Gagal memperbarui password.")
		return
	}
	refreshSessionCookieAfterUpdate(ctx, w, r, u.ID)
	okJSON(w, "Password berhasil diperbarui.", nil)
}

func handleProfileAppname(w http.ResponseWriter, r *http.Request) {
	// ponytail: nama aplikasi & logo statis (const staticAppName/staticAppLogo); ubah lewat kode + rebuild.
	fail(w, 403, "Nama aplikasi dan logo bersifat tetap.")
}
func detectImageExt(b []byte) string {
	if len(b) >= 8 && string(b[:8]) == "\x89PNG\r\n\x1a\n" {
		return "png"
	}
	if len(b) >= 3 && b[0] == 0xff && b[1] == 0xd8 && b[2] == 0xff {
		return "jpg"
	}
	if len(b) >= 6 && (string(b[:6]) == "GIF87a" || string(b[:6]) == "GIF89a") {
		return "gif"
	}
	if len(b) >= 12 && string(b[:4]) == "RIFF" && string(b[8:12]) == "WEBP" {
		return "webp"
	}
	return ""
}

func decodeB64(s string) ([]byte, error) {
	return base64.StdEncoding.DecodeString(s)
}

// ---------- Users ----------

// parsePermsBody: baca permissions dari body (array string); filter ke registry.
// Atribut tidak ada/null -> "" (pakai default per role).
// Array kosong [] -> "[]" (tanpa permission, bukan default role).
func parsePermsBody(m map[string]any) (string, error) {
	v, ok := m["permissions"]
	if !ok || v == nil {
		return "", nil
	}
	arr, ok := v.([]any)
	if !ok {
		return "", fmt.Errorf("format permissions tidak valid")
	}
	labels := capabilityLabels()
	keys := []string{}
	seen := map[string]bool{}
	for _, it := range arr {
		k := fmt.Sprint(it)
		if _, known := labels[k]; known && !seen[k] {
			keys = append(keys, k)
			seen[k] = true
		}
	}
	b, _ := json.Marshal(keys)
	return string(b), nil
}

// canManageRole: hanya super_admin yang boleh membuat/mengubah/menghapus akun super_admin.
func canManageRole(actor *SessionUser, role string) bool {
	return role != "super_admin" || (actor != nil && actor.Role == "super_admin")
}

func superAdminCount(ctx context.Context) (int64, error) {
	row, err := queryOne(ctx, "SELECT COUNT(*) AS c FROM users WHERE role='super_admin'")
	if err != nil {
		return 0, err
	}
	if row == nil {
		return 0, nil
	}
	return toInt64(row["c"]), nil
}

func handleUsersPost(w http.ResponseWriter, r *http.Request) {
	u := requireCap(w, r, "users.manage")
	if u == nil {
		return
	}
	ctx := r.Context()
	m := readJSON(r)
	username := strings.TrimSpace(jStr(m, "username"))
	name := strings.TrimSpace(jStr(m, "name"))
	role := jStr(m, "role")
	password := jStr(m, "password")
	id := jInt(m, "id")
	permsJSON, perr := parsePermsBody(m)
	if perr != nil {
		fail(w, 400, "Format permission tidak valid.")
		return
	}
	if id != 0 {
		// edit (ekstensi Go; TS asli hanya create) — validasi sama ketatnya dengan create
		old, oerr := queryOne(ctx, "SELECT username, role FROM users WHERE id=?", id)
		if oerr != nil {
			fail(w, 500, "Gagal memuat data user.")
			return
		}
		if old == nil {
			fail(w, 404, "User tidak ditemukan.")
			return
		}
		oldRole := toStr(old["role"])
		if name == "" || username == "" {
			fail(w, 400, "Nama dan username wajib diisi.")
			return
		}
		if len(username) < 3 {
			fail(w, 400, "Username minimal 3 karakter.")
			return
		}
		if role == "" {
			// role kosong = pertahankan role lama (jangan sampai tertulis '')
			role = oldRole
		}
		if !validRoles()[role] {
			fail(w, 400, "Role tidak valid.")
			return
		}
		if !canManageRole(u, oldRole) || !canManageRole(u, role) {
			fail(w, 403, "Hanya Super Admin yang dapat mengelola akun Super Admin.")
			return
		}
		if oldRole == "super_admin" && role != "super_admin" {
			cnt, cerr := superAdminCount(ctx)
			if cerr != nil {
				fail(w, 500, "Gagal memeriksa jumlah Super Admin.")
				return
			}
			if cnt <= 1 {
				fail(w, 400, "Super Admin terakhir tidak dapat diturunkan.")
				return
			}
		}
		if password != "" && len(password) < 6 {
			fail(w, 400, "Password minimal 6 karakter.")
			return
		}
		if password != "" {
			// Reset password akun lain wajib re-autentikasi dengan password pelaku.
			actorRow, aerr := queryOne(ctx, "SELECT password FROM users WHERE id=?", u.ID)
			if aerr != nil || actorRow == nil {
				fail(w, 500, "Gagal memverifikasi password Anda.")
				return
			}
			if bcrypt.CompareHashAndPassword([]byte(toStr(actorRow["password"])), []byte(jStr(m, "current_password"))) != nil {
				fail(w, 400, "Password Anda saat ini tidak sesuai.")
				return
			}
		}
		exist, _ := queryOne(ctx, "SELECT id FROM users WHERE username=? AND id<>?", username, id)
		if exist != nil {
			fail(w, 400, "Username sudah digunakan.")
			return
		}
		if password != "" {
			h, herr := bcrypt.GenerateFromPassword([]byte(password), 10)
			if herr != nil {
				fail(w, 500, "Gagal memproses password.")
				return
			}
			if execFail(w, ctx, "ubah user", "UPDATE users SET username=?,name=?,role=?,password=?,permissions=?,session_version=COALESCE(session_version,0)+1 WHERE id=?", username, name, role, string(h), permsJSON, id) {
				return
			}
		} else {
			if execFail(w, ctx, "ubah user", "UPDATE users SET username=?,name=?,role=?,permissions=? WHERE id=?", username, name, role, permsJSON, id) {
				return
			}
		}
		if id == u.ID {
			refreshSessionCookieAfterUpdate(ctx, w, r, id)
		}
		okJSON(w, fmt.Sprintf("User %s berhasil diubah.", username), nil)
		return
	}
	if name == "" || username == "" || password == "" {
		fail(w, 400, "Nama, username, dan password wajib diisi.")
		return
	}
	if len(username) < 3 {
		fail(w, 400, "Username minimal 3 karakter.")
		return
	}
	if len(password) < 6 {
		fail(w, 400, "Password minimal 6 karakter.")
		return
	}
	if !validRoles()[role] {
		fail(w, 400, "Role tidak valid.")
		return
	}
	if !canManageRole(u, role) {
		fail(w, 403, "Hanya Super Admin yang dapat membuat akun Super Admin.")
		return
	}
	exist, _ := queryOne(ctx, "SELECT id FROM users WHERE username=?", username)
	if exist != nil {
		fail(w, 400, "Username sudah digunakan.")
		return
	}
	h, herr := bcrypt.GenerateFromPassword([]byte(password), 10)
	if herr != nil {
		fail(w, 500, "Gagal memproses password.")
		return
	}
	if execFail(w, ctx, "tambah user", "INSERT INTO users (username,password,name,role,permissions) VALUES (?,?,?,?,?)", username, string(h), name, role, permsJSON) {
		return
	}
	okJSON(w, fmt.Sprintf("User %s berhasil ditambahkan.", username), nil)
}

func handleDelete(w http.ResponseWriter, r *http.Request, table string) {
	u := requireUser(w, r)
	if u == nil {
		return
	}
	needCap := map[string]string{"users": "users.manage", "customers": "customers.delete", "packages": "packages.manage", "routers": "routers.manage", "olts": "olt.manage"}[table]
	if needCap == "" || !hasCapability(u, needCap) {
		fail(w, 403, "Akses ditolak.")
		return
	}
	ctx := r.Context()
	id := toInt64(r.PathValue("id"))
	if table == "users" {
		if id == u.ID {
			fail(w, 400, "Tidak bisa menghapus akun yang sedang login.")
			return
		}
		row, rerr := queryOne(ctx, "SELECT username, role FROM users WHERE id=?", id)
		if rerr != nil {
			fail(w, 500, "Gagal memuat data user.")
			return
		}
		if row == nil {
			fail(w, 404, "User tidak ditemukan.")
			return
		}
		targetRole := toStr(row["role"])
		if !canManageRole(u, targetRole) {
			fail(w, 403, "Hanya Super Admin yang dapat menghapus akun Super Admin.")
			return
		}
		if targetRole == "super_admin" {
			cnt, cerr := superAdminCount(ctx)
			if cerr != nil {
				fail(w, 500, "Gagal memeriksa jumlah Super Admin.")
				return
			}
			if cnt <= 1 {
				fail(w, 400, "Super Admin terakhir tidak dapat dihapus.")
				return
			}
		}
		if execFail(w, ctx, "hapus user", "DELETE FROM users WHERE id=?", id) {
			return
		}
		okJSON(w, fmt.Sprintf("User %s dihapus.", toStr(row["username"])), nil)
		return
	}
	// whitelist eksplisit — jangan pernah interpolasi nama tabel dari input
	switch table {
	case "packages", "customers", "routers", "olts":
	default:
		fail(w, 400, "Tabel tidak valid.")
		return
	}
	var fotoRef string
	if table == "customers" {
		if row, _ := queryOne(ctx, "SELECT foto_rumah FROM customers WHERE id=?", id); row != nil {
			fotoRef = toStr(row["foto_rumah"])
		}
	}
	if execFail(w, ctx, "hapus data", "DELETE FROM "+table+" WHERE id=?", id) {
		return
	}
	if fotoRef != "" {
		deleteUpload(fotoRef)
	}
	msgs := map[string]string{"packages": "Paket berhasil dihapus.", "customers": "Pelanggan berhasil dihapus.", "routers": "Router berhasil dihapus.", "olts": "OLT berhasil dihapus."}
	okJSON(w, msgs[table], nil)
}

// ---------- Packages ----------

func handlePackagesPost(w http.ResponseWriter, r *http.Request) {
	if requireCap(w, r, "packages.manage") == nil {
		return
	}
	ctx := r.Context()
	m := readJSON(r)
	name := strings.TrimSpace(jStr(m, "name"))
	price := jNum(m, "price")
	profile := jStr(m, "mikrotik_profile")
	if profile == "" {
		profile = "default"
	}
	id := jInt(m, "id")
	if name == "" {
		fail(w, 400, "Nama paket wajib diisi.")
		return
	}
	if price < 0 {
		fail(w, 400, "Harga tidak valid (harus >= 0).")
		return
	}
	if id != 0 {
		if execFail(w, ctx, "ubah paket", "UPDATE packages SET nama_paket=?,harga=?,profile_mikrotik=? WHERE id=?", name, price, profile, id) {
			return
		}
		okJSON(w, "Paket berhasil diubah.", nil)
		return
	}
	if execFail(w, ctx, "tambah paket", "INSERT INTO packages (nama_paket,harga,profile_mikrotik) VALUES (?,?,?)", name, price, profile) {
		return
	}
	okJSON(w, "Paket berhasil ditambahkan.", nil)
}

// ---------- OLT ----------

func handleOltsData(w http.ResponseWriter, r *http.Request) {
	if requireCap(w, r, "olt.view") == nil {
		return
	}
	ctx := r.Context()
	rows, _ := queryAll(ctx, "SELECT * FROM olts ORDER BY nama_olt ASC")
	writeJSON(w, 200, map[string]any{"success": true, "rows": emptySlice(rows)})
}

func handleOltsPost(w http.ResponseWriter, r *http.Request) {
	if requireCap(w, r, "olt.manage") == nil {
		return
	}
	ctx := r.Context()
	m := readJSON(r)
	nama := strings.TrimSpace(jStr(m, "nama"))
	lokasi := strings.TrimSpace(jStr(m, "lokasi"))
	url := strings.TrimSpace(jStr(m, "url"))
	id := jInt(m, "id")
	if nama == "" {
		fail(w, 400, "Nama OLT wajib diisi.")
		return
	}
	if id != 0 {
		if execFail(w, ctx, "ubah olt", "UPDATE olts SET nama_olt=?,lokasi=?,url_remote=? WHERE id=?", nama, lokasi, url, id) {
			return
		}
		okJSON(w, "OLT berhasil diubah.", nil)
		return
	}
	if execFail(w, ctx, "tambah olt", "INSERT INTO olts (nama_olt,lokasi,url_remote) VALUES (?,?,?)", nama, lokasi, url) {
		return
	}
	okJSON(w, "OLT berhasil ditambahkan.", nil)
}

// ---------- Routers ----------

func handleRoutersPost(w http.ResponseWriter, r *http.Request) {
	if requireCap(w, r, "routers.manage") == nil {
		return
	}
	ctx := r.Context()
	m := readJSON(r)
	id := jInt(m, "id")
	name := jStr(m, "name")
	ip := jStr(m, "ip")
	username := jStr(m, "username")
	password := jStr(m, "password")
	port := jInt(m, "port")
	if port == 0 {
		port = 8728
	}
	rport := jInt(m, "remote_port")
	if rport == 0 {
		rport = 22
	}
	rport = clampInt64(rport, 1, 65535)
	if id != 0 {
		if password != "" {
			if execFail(w, ctx, "ubah router", "UPDATE routers SET lokasi_site=?,ip_address=?,api_username=?,api_password=?,api_port=?,remote_port=?,status='unknown' WHERE id=?", name, ip, username, encryptPassword(password), port, rport, id) {
				return
			}
		} else {
			if execFail(w, ctx, "ubah router", "UPDATE routers SET lokasi_site=?,ip_address=?,api_username=?,api_port=?,remote_port=?,status='unknown' WHERE id=?", name, ip, username, port, rport, id) {
				return
			}
		}
		okJSON(w, "Router berhasil diubah.", nil)
		return
	}
	if execFail(w, ctx, "tambah router", "INSERT INTO routers (lokasi_site,ip_address,api_username,api_password,api_port,status,remote_port) VALUES (?,?,?,?,?,'unknown',?)", name, ip, username, encryptPassword(password), port, rport) {
		return
	}
	okJSON(w, "Router berhasil ditambahkan.", nil)
}

func clampInt64(v, lo, hi int64) int64 {
	if v < lo {
		return lo
	}
	if v > hi {
		return hi
	}
	return v
}

func handleMikrotikTest(w http.ResponseWriter, r *http.Request) {
	if requireCap(w, r, "mikrotik.test") == nil {
		return
	}
	ctx := r.Context()
	m := readJSON(r)
	rid := jInt(m, "router_id")
	row, _ := queryOne(ctx, "SELECT * FROM routers WHERE id=?", rid)
	if row == nil {
		fail(w, 404, "Router tidak ditemukan")
		return
	}
	row = decryptRouter(row)
	ip := toStr(row["ip_address"])
	ok := false
	func() {
		defer func() { _ = recover() }()
		ok = testMikrotik(row)
	}()
	st := "offline"
	if ok {
		st = "online"
	}
	_, _ = queryExec(ctx, "UPDATE routers SET status=?,last_check=datetime('now','localtime') WHERE id=?", st, toInt64(row["id"]))
	if ok {
		writeJSON(w, 200, map[string]any{"success": true, "message": fmt.Sprintf("Konek ke %s OK", ip)})
	} else {
		writeJSON(w, 200, map[string]any{"success": false, "message": fmt.Sprintf("Gagal konek ke %s", ip)})
	}
}

func handlePppSecrets(w http.ResponseWriter, r *http.Request) {
	if requireCap(w, r, "pppoe.view") == nil {
		return
	}
	ctx := r.Context()
	rid := toInt64(r.URL.Query().Get("router_id"))
	row, _ := queryOne(ctx, "SELECT * FROM routers WHERE id=?", rid)
	if row == nil {
		// TS: 200 "Router tidak ditemukan."
		writeJSON(w, 200, map[string]any{"success": false, "message": "Router tidak ditemukan."})
		return
	}
	row = decryptRouter(row)
	ip := toStr(row["ip_address"])
	api := routerROS(row, 5*time.Second)
	if !api.connect() {
		writeJSON(w, 200, map[string]any{"success": false, "message": fmt.Sprintf("Gagal konek ke MikroTik %s", ip)})
		return
	}
	defer api.disconnect()
	rows, err := api.comm("/ppp/secret/print", nil, nil)
	if err != nil {
		writeJSON(w, 200, map[string]any{"success": false, "message": fmt.Sprintf("Gagal ambil /ppp/secret: %s", err.Error())})
		return
	}
	if e := rosTrap(rows); e != "" {
		writeJSON(w, 200, map[string]any{"success": false, "message": fmt.Sprintf("Gagal ambil /ppp/secret: %s", e)})
		return
	}
	secrets := []map[string]any{}
	for _, s := range rows {
		// lewati penanda protokol (!done/!re) dan baris tanpa nama
		if toStr(s["name"]) == "" {
			continue
		}
		secrets = append(secrets, map[string]any{
			"name": toStr(s["name"]), "service": toStr(s["service"]),
			"profile": toStr(s["profile"]), "remoteAddress": toStr(s["remote-address"]),
		})
	}
	sort.Slice(secrets, func(i, j int) bool { return secrets[i]["name"].(string) < secrets[j]["name"].(string) })
	writeJSON(w, 200, map[string]any{"success": true, "secrets": secrets})
}

// ---------- Customers ----------

func handleCustomersPost(w http.ResponseWriter, r *http.Request) {
	u := requireUser(w, r)
	if u == nil {
		return
	}
	// Tolak sebelum parsing body bila user tidak punya kapabilitas pelanggan sama sekali.
	if !hasCapability(u, "customers.register") && !hasCapability(u, "customers.edit") {
		fail(w, 403, "Akses ditolak.")
		return
	}
	ctx := r.Context()
	ct := r.Header.Get("Content-Type")
	isMulti := strings.Contains(ct, "multipart/form-data")
	m := map[string]any{}
	if isMulti {
		r.Body = http.MaxBytesReader(w, r.Body, maxCustomerFormBytes)
		if err := r.ParseMultipartForm(8 << 20); err != nil {
			if r.MultipartForm != nil {
				r.MultipartForm.RemoveAll()
			}
			var mbe *http.MaxBytesError
			if errors.As(err, &mbe) {
				fail(w, 413, "Ukuran data terlalu besar.")
				return
			}
			fail(w, 400, "Data form tidak valid.")
			return
		}
		if r.MultipartForm != nil {
			defer r.MultipartForm.RemoveAll()
		}
		for k := range r.Form {
			m[k] = r.FormValue(k)
		}
	} else {
		m = readJSON(r)
	}
	id := jInt(m, "id")
	if id != 0 {
		if !hasCapability(u, "customers.edit") {
			fail(w, 403, "Akses ditolak.")
			return
		}
	} else if !hasCapability(u, "customers.register") {
		fail(w, 403, "Akses ditolak.")
		return
	}
	name := strings.TrimSpace(jStr(m, "name"))
	address := jStr(m, "address")
	phone := jStr(m, "phone")
	routerID := jInt(m, "router_id")
	packageID := jInt(m, "package_id")
	status := jStr(m, "status")
	if status != "aktif" && status != "isolir" {
		status = "aktif"
	}
	pppoe := strings.TrimSpace(jStr(m, "username_pppoe"))
	passPppoe := jStr(m, "password_pppoe")
	if id != 0 && (name == "" || packageID == 0) {
		fail(w, 400, "Nama dan paket wajib diisi.")
		return
	}
	var fotoBuf []byte
	var fotoExt string
	if isMulti {
		if f, fh, ok := readUpload(r, "foto_rumah"); ok {
			defer f.Close()
			if fh.Size > maxImageUploadBytes {
				fail(w, 400, errImageTooLarge.Error())
				return
			}
			buf, ext, rerr := readImageUpload(f, maxImageUploadBytes)
			if rerr != nil {
				switch {
				case errors.Is(rerr, errImageTooLarge):
					fail(w, 400, errImageTooLarge.Error())
				case errors.Is(rerr, errImageFormat):
					fail(w, 400, errImageFormat.Error())
				default:
					fail(w, 400, "Gagal membaca foto rumah.")
				}
				return
			}
			fotoBuf, fotoExt = buf, ext
		}
	}
	if id != 0 {
		// edit: validasi sama ketatnya dengan create (duplikat PPPoE, nama, paket)
		if name == "" || packageID == 0 {
			fail(w, 400, "Nama dan paket wajib diisi.")
			return
		}
		if pppoe != "" {
			exist, _ := queryOne(ctx, "SELECT id FROM customers WHERE pppoe_username=? AND id<>?", pppoe, id)
			if exist != nil {
				fail(w, 400, "Username PPPoE sudah dipakai pelanggan lain.")
				return
			}
		}
		if owner := waOwner(ctx, phone, id); owner != "" {
			fail(w, 400, fmt.Sprintf("Nomor WhatsApp sudah terdaftar atas nama %s.", owner))
			return
		}
		oldCust, _ := queryOne(ctx, "SELECT router_id,pppoe_username FROM customers WHERE id=?", id)
		fotoURL := ""
		if len(fotoBuf) > 0 {
			saved, serr := saveCustomerPhoto(fotoBuf, fotoExt)
			if serr != nil {
				fail(w, 500, "Gagal simpan foto: "+serr.Error())
				return
			}
			fotoURL = saved
		}
		if fotoURL != "" {
			if execFail(w, ctx, "ubah pelanggan", "UPDATE customers SET nama_pelanggan=?,alamat=?,whatsapp=?,router_id=?,package_id=?,status=?,pppoe_username=?,foto_rumah=? WHERE id=?", name, address, phone, nilIfZero(routerID), nilIfZero(packageID), status, pppoe, fotoURL, id) {
				deleteUpload(fotoURL)
				return
			}
		} else {
			if execFail(w, ctx, "ubah pelanggan", "UPDATE customers SET nama_pelanggan=?,alamat=?,whatsapp=?,router_id=?,package_id=?,status=?,pppoe_username=? WHERE id=?", name, address, phone, nilIfZero(routerID), nilIfZero(packageID), status, pppoe, id) {
				return
			}
		}
		// status isolir -> disable secret di MikroTik; aktif -> enable lagi.
		tRid, tPppoe := routerID, pppoe
		if oldCust != nil {
			if tRid == 0 {
				tRid = toInt64(oldCust["router_id"])
			}
			if tPppoe == "" {
				tPppoe = toStr(oldCust["pppoe_username"])
			}
		}
		microMsg := ""
		if status == "isolir" {
			microMsg = setPppSecretDisabled(ctx, tRid, tPppoe, "yes")
		} else if status == "aktif" {
			microMsg = setPppSecretDisabled(ctx, tRid, tPppoe, "no")
		}
		okJSON(w, "Pelanggan berhasil diubah."+microMsg, nil)
		return
	}
	if name == "" || packageID == 0 {
		fail(w, 400, "Nama dan paket wajib diisi.")
		return
	}
	if pppoe != "" {
		exist, _ := queryOne(ctx, "SELECT id FROM customers WHERE pppoe_username=?", pppoe)
		if exist != nil {
			fail(w, 400, "Username PPPoE sudah dipakai pelanggan lain.")
			return
		}
	} else {
		pppoe = randPppoe()
	}
	if owner := waOwner(ctx, phone, 0); owner != "" {
		fail(w, 400, fmt.Sprintf("Nomor WhatsApp sudah terdaftar atas nama %s. Gunakan nomor lain.", owner))
		return
	}
	pkg, _ := queryOne(ctx, "SELECT profile_mikrotik FROM packages WHERE id=?", packageID)
	profile := "default"
	if pkg != nil && toStr(pkg["profile_mikrotik"]) != "" {
		profile = toStr(pkg["profile_mikrotik"])
	}
	fotoURL := ""
	if len(fotoBuf) > 0 {
		saved, serr := saveCustomerPhoto(fotoBuf, fotoExt)
		if serr != nil {
			fail(w, 500, "Gagal simpan foto: "+serr.Error())
			return
		}
		fotoURL = saved
	}
	res, err := queryExec(ctx, "INSERT INTO customers (nama_pelanggan,alamat,whatsapp,pppoe_username,router_id,package_id,status,status_koneksi,foto_rumah) VALUES (?,?,?,?,?,?,'aktif','offline',?)", name, address, phone, pppoe, nilIfZero(routerID), nilIfZero(packageID), nilIfEmpty(fotoURL))
	if err != nil {
		if fotoURL != "" {
			deleteUpload(fotoURL)
		}
		fail(w, 500, "Gagal simpan pelanggan: "+err.Error())
		return
	}
	cid := res.LastInsertID
	microMsg := ""
	if routerID != 0 {
		microMsg = createPppSecret(ctx, routerID, pppoe, passPppoe, profile, name)
	}
	waInfo := ""
	if waEnabled(ctx) && waNormalizePhone(phone) != "" {
		tpl := getSetting(ctx, "wa_tpl_aktivasi", "")
		if tpl == "" {
			tpl = waDefaultTpl("wa_tpl_aktivasi")
		}
		msg := waRender(ctx, tpl, map[string]any{"nama": name, "ppp": pppoe})
		_, _ = queryExec(ctx, "INSERT INTO wa_queue (customer_id,tipe,target,pesan,status) VALUES (?,?,?,?, 'pending')", cid, "aktivasi", waNormalizePhone(phone), msg)
		waInfo = ", WA aktivasi diantrekan."
	}
	okJSON(w, fmt.Sprintf("Pelanggan ditambahkan (PPPoE: %s)%s%s", pppoe, microMsg, waInfo), map[string]any{"id": cid, "customer_id": cid})
}

func nilIfZero(v int64) any {
	if v == 0 {
		return nil
	}
	return v
}
func nilIfEmpty(s string) any {
	if s == "" {
		return nil
	}
	return s
}

func createPppSecret(ctx context.Context, routerID int64, pppoe, password, profile, name string) string {
	row, _ := queryOne(ctx, "SELECT * FROM routers WHERE id=?", routerID)
	if row == nil {
		return " (secret PPPoE belum dibuat: router tidak ditemukan)"
	}
	row = decryptRouter(row)
	ip := toStr(row["ip_address"])
	api := routerROS(row, 5*time.Second)
	if !api.connect() {
		return fmt.Sprintf(" (secret PPPoE belum dibuat: gagal konek ke %s)", ip)
	}
	defer api.disconnect()
	exist, _ := api.comm("/ppp/secret/print", map[string]string{"?name": pppoe}, []string{"?name"})
	// comm selalu memuat sentence !done; hanya baris !re ber-name yang berarti secret ada.
	if e := rosTrap(exist); e != "" {
		return fmt.Sprintf(" (secret PPPoE gagal dicek: %s)", e)
	}
	for _, r := range exist {
		if toStr(r["name"]) == pppoe {
			return " (secret PPPoE sudah ada di MikroTik)"
		}
	}
	pw := password
	if pw == "" {
		pw = pppoe
	}
	res, err := api.comm("/ppp/secret/add", map[string]string{"name": pppoe, "service": "pppoe", "profile": profile, "password": pw, "comment": name}, []string{"name", "service", "profile", "password", "comment"})
	if err != nil {
		return fmt.Sprintf(" (secret PPPoE gagal dibuat: %s)", err.Error())
	}
	if e := rosTrap(res); e != "" {
		return fmt.Sprintf(" (secret PPPoE gagal dibuat: %s)", e)
	}
	return " (secret PPPoE dibuat di MikroTik)"
}

// setPppSecretDisabled: disabled="yes" untuk isolir, "no" untuk aktifkan lagi.
func setPppSecretDisabled(ctx context.Context, routerID int64, pppoe, disabled string) string {
	if routerID == 0 || pppoe == "" {
		return ""
	}
	row, _ := queryOne(ctx, "SELECT * FROM routers WHERE id=?", routerID)
	if row == nil {
		return ""
	}
	row = decryptRouter(row)
	api := routerROS(row, 5*time.Second)
	if !api.connect() {
		if disabled == "yes" {
			return fmt.Sprintf(" (secret PPPoE belum didisable: gagal konek ke %s)", toStr(row["ip_address"]))
		}
		return fmt.Sprintf(" (secret PPPoE belum diaktifkan: gagal konek ke %s)", toStr(row["ip_address"]))
	}
	defer api.disconnect()
	sec, _ := api.comm("/ppp/secret/print", map[string]string{"?name": pppoe}, []string{"?name"})
	sid := ""
	for _, r := range sec {
		if toStr(r["name"]) == pppoe {
			sid = toStr(r[".id"])
		}
	}
	if sid == "" {
		return " (secret PPPoE tidak ditemukan di MikroTik)"
	}
	res, err := api.talk([]string{"/ppp/secret/set", "=.id=" + sid, "=disabled=" + disabled})
	if err != nil {
		return fmt.Sprintf(" (gagal update secret PPPoE: %s)", err.Error())
	}
	if e := rosTrap(res); e != "" {
		return fmt.Sprintf(" (gagal update secret PPPoE: %s)", e)
	}
	if disabled == "yes" {
		return " Secret PPPoE didisable di MikroTik."
	}
	return " Secret PPPoE diaktifkan lagi di MikroTik."
}

func handleCustomersImport(w http.ResponseWriter, r *http.Request) {
	if requireCap(w, r, "customers.import") == nil {
		return
	}
	ctx := r.Context()
	m := readJSON(r)
	data := jStr(m, "csv_data")
	lines := []string{}
	rd := csv.NewReader(strings.NewReader(data))
	rd.FieldsPerRecord = -1
	recs, err := rd.ReadAll()
	if err != nil && len(recs) == 0 {
		fail(w, 400, "Data CSV kosong.")
		return
	}
	for _, rec := range recs {
		if len(rec) > 0 && regexp.MustCompile(`(?i)^nama,`).MatchString(strings.Join(rec, ",")) {
			continue
		}
		if len(rec) == 0 {
			continue
		}
		lines = append(lines, strings.Join(rec, "\x1f"))
	}
	if len(lines) == 0 {
		fail(w, 400, "Data CSV kosong.")
		return
	}
	routers, _ := queryAll(ctx, "SELECT * FROM routers")
	packages, _ := queryAll(ctx, "SELECT * FROM packages")
	errs := []string{}
	created, skipped := 0, 0
	for _, ln := range lines {
		c := strings.Split(ln, "\x1f")
		get := func(i int) string {
			if i < len(c) {
				return strings.TrimSpace(c[i])
			}
			return ""
		}
		nama, wa, alamat, pppoe, rName, pName, st := get(0), get(1), get(2), get(3), get(4), get(5), get(6)
		if len(c) < 3 {
			skipped++
			errs = append(errs, fmt.Sprintf("Baris lewati (kurang kolom): %s", strings.Join(c, ",")))
			continue
		}
		if nama == "" || pppoe == "" {
			skipped++
			errs = append(errs, fmt.Sprintf("Lewati: nama/pppoe kosong: %s", pppoe))
			continue
		}
		exist, _ := queryOne(ctx, "SELECT id FROM customers WHERE pppoe_username=?", pppoe)
		if exist != nil {
			skipped++
			errs = append(errs, fmt.Sprintf("Lewati (pppoe sudah ada): %s", pppoe))
			continue
		}
		if owner := waOwner(ctx, wa, 0); owner != "" {
			skipped++
			errs = append(errs, fmt.Sprintf("Lewati (WA sudah terdaftar atas nama %s): %s", owner, nama))
			continue
		}
		var pkgID, rid any
		found := false
		for _, p := range packages {
			if strings.EqualFold(toStr(p["nama_paket"]), pName) {
				pkgID = p["id"]
				found = true
			}
		}
		if !found {
			skipped++
			errs = append(errs, fmt.Sprintf("Lewati (paket tidak dikenal): %s untuk %s", pName, nama))
			continue
		}
		for _, rr := range routers {
			if strings.EqualFold(toStr(rr["lokasi_site"]), rName) {
				rid = rr["id"]
			}
		}
		if st != "aktif" && st != "isolir" {
			st = "aktif"
		}
		_, err := queryExec(ctx, "INSERT INTO customers (nama_pelanggan,alamat,whatsapp,pppoe_username,router_id,package_id,status,status_koneksi) VALUES (?,?,?,?,?,?,?,'offline')", nama, alamat, wa, pppoe, rid, pkgID, st)
		if err != nil {
			skipped++
			errs = append(errs, "Lewati: "+err.Error())
			continue
		}
		created++
	}
	if len(errs) > 20 {
		errs = errs[:20]
	}
	warn := " PERINGATAN: pelanggan hanya dibuat di database — secret PPPoE di MikroTik BELUM dibuat, buat manual per pelanggan/router."
	writeJSON(w, 200, map[string]any{
		"success": true,
		"message": fmt.Sprintf("Impor selesai: %d ditambahkan, %d dilewati.%s", created, skipped, warn),
		"created": created, "skipped": skipped, "errors": errs,
	})
}

// ---------- Pay invoice ----------

func handlePayInvoice(w http.ResponseWriter, r *http.Request) {
	me := requireCap(w, r, "invoices.pay")
	if me == nil {
		return
	}
	ctx := r.Context()
	m := readJSON(r)
	iid := jInt(m, "invoice_id")
	if iid == 0 {
		fail(w, 400, "invoice_id tidak valid")
		return
	}
	inv, _ := queryOne(ctx, "SELECT i.*,c.nama_pelanggan,c.whatsapp,c.pppoe_username,c.router_id,c.package_id FROM invoices i JOIN customers c ON c.id=i.customer_id WHERE i.id=?", iid)
	if inv == nil {
		fail(w, 404, "Tagihan tidak ditemukan")
		return
	}
	metode := strings.ToLower(strings.TrimSpace(jStr(m, "metode")))
	switch metode {
	case "tunai", "transfer", "qris", "lainnya":
	default:
		fail(w, 400, "Metode pembayaran wajib dipilih (tunai/transfer/qris/lainnya).")
		return
	}
	st := toStr(inv["status"])
	if st == "paid" || st == "lunas" {
		writeJSON(w, 200, map[string]any{"success": true, "message": "Tagihan sudah lunas"})
		return
	}
	// Guard atomik: UPDATE hanya lolos bila status BELUM lunas — dua pembayaran
	// bersamaan tidak bisa sama-sama masuk (statement kedua melihat 0 baris di tx yang sama).
	custID := toInt64(inv["customer_id"])
	var otherNunggak int64
	{
		row, _ := queryOne(ctx, "SELECT COUNT(*) as c FROM invoices WHERE customer_id=? AND id<>? AND status NOT IN ('paid','lunas')", custID, iid)
		if row != nil {
			otherNunggak = toInt64(row["c"])
		}
	}
	stmts := [][]any{
		{"UPDATE invoices SET status='paid',tanggal_lunas=datetime('now','localtime') WHERE id=? AND status NOT IN ('paid','lunas')", iid},
		{"INSERT INTO payments (invoice_id,nominal_bayar,tanggal_bayar,diproses_oleh,keterangan,metode) VALUES (?,?,datetime('now','localtime'),?,'Pelunasan via admin',?)", iid, toFloat(inv["total_tagihan"]), me.ID, metode},
	}
	if otherNunggak == 0 {
		stmts = append(stmts, []any{"UPDATE customers SET status='aktif' WHERE id=?", custID})
	}
	changes, err := txExecResult(ctx, stmts)
	if err == nil && changes[0] == 0 {
		writeJSON(w, 200, map[string]any{"success": true, "message": "Tagihan sudah lunas"})
		return
	}
	if err != nil {
		fail(w, 500, "Gagal update DB: "+err.Error())
		return
	}
	microMsg := ""
	if otherNunggak == 0 {
		microMsg = enablePppSecret(ctx, inv)
	}
	waMsg := sendKwitansiWA(ctx, inv, me, false)
	suffix := ""
	if otherNunggak > 0 {
		suffix = fmt.Sprintf(" Pelanggan tetap isolir: masih ada %d tagihan nunggak lain.", otherNunggak)
	}
	writeJSON(w, 200, map[string]any{"success": true, "message": fmt.Sprintf("Tagihan dilunasi. %s%s%s", microMsg, waMsg, suffix)})
}

func enablePppSecret(ctx context.Context, inv map[string]any) string {
	rid := toInt64(inv["router_id"])
	pppoe := toStr(inv["pppoe_username"])
	if rid == 0 || pppoe == "" {
		return ""
	}
	row, _ := queryOne(ctx, "SELECT * FROM routers WHERE id=?", rid)
	if row == nil {
		return ""
	}
	row = decryptRouter(row)
	pkgProf := ""
	if pid := toInt64(inv["package_id"]); pid != 0 {
		if p, err := queryOne(ctx, "SELECT profile_mikrotik FROM packages WHERE id=?", pid); err == nil && p != nil {
			pkgProf = strings.TrimSpace(toStr(p["profile_mikrotik"]))
		}
	}
	api := routerROS(row, 5*time.Second)
	if !api.connect() {
		return fmt.Sprintf(" (gagal aktifkan PPPoE di MikroTik %s)", toStr(row["ip_address"]))
	}
	defer api.disconnect()
	sec, _ := api.comm("/ppp/secret/print", map[string]string{"?name": pppoe}, []string{"?name"})
	sid := ""
	for _, r := range sec {
		if toStr(r["name"]) == pppoe {
			sid = toStr(r[".id"])
		}
	}
	if sid == "" {
		return " (secret PPPoE tidak ditemukan di MikroTik)"
	}
	res, err := api.talk(pppSecretActivateArgs(sid, pkgProf))
	if err != nil {
		return fmt.Sprintf(" (gagal aktifkan PPPoE: %s)", err.Error())
	}
	if e := rosTrap(res); e != "" {
		return fmt.Sprintf(" (gagal aktifkan PPPoE: %s)", e)
	}
	return " PPPoE diaktifkan kembali di MikroTik."
}

// pppSecretActivateArgs membangun argumen /ppp/secret/set. Profile hanya diikutkan
// bila tersedia, agar profile yang sudah ada tidak tertimpa nilai default.
func pppSecretActivateArgs(sid, profile string) []string {
	args := []string{"/ppp/secret/set", "=.id=" + sid, "=disabled=no"}
	if profile = strings.TrimSpace(profile); profile != "" {
		args = append(args, "=profile="+profile)
	}
	return args
}

// sendKwitansiWA: bila lunas kirim kwitansi (gambar bila wa_kwitansi_image=1), selain itu teks tagihan. return suffix pesan.
func sendKwitansiWA(ctx context.Context, inv map[string]any, me *SessionUser, manual bool) string {
	if !waEnabled(ctx) {
		return ""
	}
	phone := toStr(inv["whatsapp"])
	paid := toStr(inv["status"]) == "paid" || toStr(inv["status"]) == "lunas" || manual && false
	// saat dipanggil dari pay_invoice status di DB sudah paid; dari wa_send_invoice cek status inv asli
	if manual {
		paid = toStr(inv["status"]) == "paid" || toStr(inv["status"]) == "lunas"
	} else {
		paid = true
	}
	nominal := rupiah(inv["total_tagihan"])
	tglLunas := toStr(inv["tanggal_lunas"])
	if tglLunas == "" {
		tglLunas = todayLocal()
	}
	admin := ""
	if me != nil {
		admin = me.Name
	}
	if paid && getSetting(ctx, "wa_kwitansi_image", "1") == "1" {
		res, err := renderKwitansiImage(ctx, KwitansiData{
			Nomor: toStr(inv["nomor_tagihan"]), TanggalLunas: tglLunas,
			Nama: toStr(inv["nama_pelanggan"]), Periode: toStr(inv["periode_bulan"]),
			Nominal: toFloat(inv["total_tagihan"]), Admin: admin,
		})
		if err == nil && isTrue(res["ok"]) {
			captionTpl := getSetting(ctx, "wa_tpl_kwitansi", "")
			if captionTpl == "" {
				captionTpl = waDefaultTpl("wa_tpl_kwitansi")
			}
			caption := waRender(ctx, captionTpl, map[string]any{
				"nama": toStr(inv["nama_pelanggan"]), "periode": toStr(inv["periode_bulan"]),
				"nominal": nominal, "nomor": toStr(inv["nomor_tagihan"]),
				"jatuh_tempo": toStr(inv["batas_bayar"]), "tanggal_lunas": tglLunas, "admin": admin,
			})
			r := waSendImage(ctx, toInt64(inv["customer_id"]), "kwitansi", phone, caption, toStr(res["path"]), toStr(res["url"]))
			if r.OK {
				return " WA kwitansi gambar terkirim."
			}
			// fallback teks
		}
		if err != nil {
			logWa(ctx, toInt64(inv["customer_id"]), "kwitansi", phone, "", "gagal", "render gambar kwitansi: "+err.Error())
		}
	}
	tplKey := "wa_tpl_tagihan"
	if paid {
		tplKey = "wa_tpl_kwitansi"
	}
	tpl := getSetting(ctx, tplKey, "")
	if tpl == "" {
		tpl = waDefaultTpl(tplKey)
	}
	msg := waRender(ctx, tpl, map[string]any{
		"nama": toStr(inv["nama_pelanggan"]), "periode": toStr(inv["periode_bulan"]),
		"nominal": nominal, "nomor": toStr(inv["nomor_tagihan"]),
		"jatuh_tempo": toStr(inv["batas_bayar"]), "tanggal_lunas": tglLunas, "admin": admin,
	})
	r := waSend(ctx, toInt64(inv["customer_id"]), map[bool]string{true: "kwitansi", false: "tagihan"}[paid], phone, msg)
	if r.OK {
		kind := "tagihan"
		if paid {
			kind = "kwitansi"
		}
		return fmt.Sprintf(" WA %s terkirim.", kind)
	}
	return fmt.Sprintf(" WA gagal: %s", r.Message)
}

// ---------- Invoice massal ----------

var periodeRe = regexp.MustCompile(`^\d{4}-\d{2}$`)
var dateRe = regexp.MustCompile(`^\d{4}-\d{2}-\d{2}$`)

// massInvoiceNomorCandidates: nomor dasar lalu sufiks -2..-99 sebagai fallback
// bila nomor dasar sudah dipakai tagihan lain.
func massInvoiceNomorCandidates(base string) []string {
	out := make([]string, 0, 99)
	out = append(out, base)
	for s := 2; s <= 99; s++ {
		out = append(out, fmt.Sprintf("%s-%d", base, s))
	}
	return out
}

// insertMassInvoice mencoba menyimpan satu tagihan massal dan mengembalikan
// nomor yang benar-benar tersimpan. created=false berarti tagihan tidak dibuat
// (pelanggan sudah punya tagihan periode ini atau semua kandidat nomor bentrok).
func insertMassInvoice(ctx context.Context, cid int64, periode, base string, harga float64, batas string) (string, bool, error) {
	for _, nomor := range massInvoiceNomorCandidates(base) {
		res, err := queryExec(ctx, "INSERT INTO invoices (nomor_tagihan,customer_id,periode_bulan,total_tagihan,tanggal_dibuat,batas_bayar,status) VALUES (?,?,?,?,datetime('now','localtime'),?,'unpaid') ON CONFLICT DO NOTHING", nomor, cid, periode, harga, batas)
		if err != nil {
			return "", false, err
		}
		if res.Changes > 0 {
			return nomor, true, nil
		}
		// Konflik bisa karena nomor_tagihan bentrok dengan tagihan pelanggan lain
		// atau karena pelanggan ini sudah punya tagihan pada periode tersebut.
		// Untuk kasus kedua, sufiks tidak akan menolong: berhenti tanpa antre WA.
		exist, err := queryOne(ctx, "SELECT id FROM invoices WHERE customer_id=? AND periode_bulan=? LIMIT 1", cid, periode)
		if err != nil {
			return "", false, err
		}
		if exist != nil {
			return "", false, nil
		}
	}
	return "", false, nil
}

// queueMassInvoiceWA mengantrekan WA tagihan. duplicate=true bila sudah ada
// antrean pending untuk pelanggan dengan nomor tagihan tersebut.
func queueMassInvoiceWA(ctx context.Context, cid int64, phone, msg, nomor string) (bool, error) {
	dup, err := queryOne(ctx, "SELECT id FROM wa_queue WHERE status='pending' AND customer_id=? AND pesan ILIKE '%'||?||'%' LIMIT 1", cid, nomor)
	if err != nil {
		return false, err
	}
	if dup != nil {
		return true, nil
	}
	if _, err := queryExec(ctx, "INSERT INTO wa_queue (customer_id,tipe,target,pesan,status) VALUES (?,?,?,?, 'pending')", cid, "tagihan", phone, msg); err != nil {
		return false, err
	}
	return false, nil
}

func handleInvMassGenerate(w http.ResponseWriter, r *http.Request) {
	if requireCap(w, r, "invoices.mass") == nil {
		return
	}
	ctx := r.Context()
	m := readJSON(r)
	periode := jStr(m, "periode")
	batas := jStr(m, "batas_bayar")
	scope := jStr(m, "scope")
	if scope != "aktif" && scope != "isolir" && scope != "semua" {
		scope = "aktif"
	}
	if !periodeRe.MatchString(periode) {
		fail(w, 400, "Periode tidak valid.")
		return
	}
	if !dateRe.MatchString(batas) {
		fail(w, 400, "Jatuh tempo tidak valid.")
		return
	}
	wantWA := jBool(m, "wa") || jStr(m, "wa") == "1"
	inScope := "('aktif')"
	if scope == "isolir" {
		inScope = "('isolir')"
	} else if scope == "semua" {
		inScope = "('aktif','isolir')"
	}
	cidOnly := jInt(m, "customer_id")
	// ponytail: satu query untuk massal & per-pelanggan; filter customer_id opsional.
	whereCust := ""
	qargs := []any{}
	if cidOnly > 0 {
		whereCust = " AND c.id=?"
		qargs = append(qargs, cidOnly)
	}
	qargs = append(qargs, periode)
	rows, err := queryAll(ctx, fmt.Sprintf(`SELECT c.id,c.nama_pelanggan,c.whatsapp,p.harga FROM customers c JOIN packages p ON p.id=c.package_id WHERE c.status IN %s%s AND NOT EXISTS (SELECT 1 FROM invoices i WHERE i.customer_id=c.id AND i.periode_bulan=?) ORDER BY c.nama_pelanggan`, inScope, whereCust), qargs...)
	if err != nil {
		dbFail(w, err, "ambil pelanggan tagihan massal")
		return
	}
	created, waQueued, waSkip, waFailed := 0, 0, 0, 0
	ym := strings.ReplaceAll(periode, "-", "")
	for _, row := range rows {
		cid := toInt64(row["id"])
		nomorBase := fmt.Sprintf("INV-%s-%d", ym, cid)
		nomor, made, err := insertMassInvoice(ctx, cid, periode, nomorBase, toFloat(row["harga"]), batas)
		if err != nil {
			dbFail(w, err, "buat tagihan massal")
			return
		}
		if !made {
			// Jangan antrekan WA bila tagihan tidak benar-benar tersimpan.
			continue
		}
		created++
		if wantWA {
			phone := waNormalizePhone(toStr(row["whatsapp"]))
			if !waEnabled(ctx) {
				waSkip++
			} else if phone == "" {
				waSkip++
			} else {
				tpl := getSetting(ctx, "wa_tpl_tagihan", "")
				if tpl == "" {
					tpl = waDefaultTpl("wa_tpl_tagihan")
				}
				msg := waRender(ctx, tpl, map[string]any{
					"nama": toStr(row["nama_pelanggan"]), "periode": periode,
					"nominal": rupiah(row["harga"]), "nomor": nomor, "jatuh_tempo": batas,
				})
				dup, err := queueMassInvoiceWA(ctx, cid, phone, msg, nomor)
				if err != nil {
					log.Printf("[wa] gagal antrekan tagihan pelanggan %d (%s): %v", cid, nomor, err)
					waFailed++
				} else if dup {
					waSkip++
				} else {
					waQueued++
				}
			}
		}
	}
	waInfo := ""
	if waEnabled(ctx) {
		if wantWA {
			waInfo = fmt.Sprintf(", WA diantrekan: %d (lewati %d)", waQueued, waSkip)
			if waFailed > 0 {
				waInfo += fmt.Sprintf(", gagal diantrekan: %d", waFailed)
			}
		} else {
			waInfo = ", WA tidak diantrekan"
		}
	} else if wantWA {
		waInfo = " (WA nonaktif)"
	}
	// sesuai laporan: bila scope/wa nonaktif tetap; format base:
	writeJSON(w, 200, map[string]any{
		"success": true,
		"message": func() string {
			if cidOnly > 0 {
				return fmt.Sprintf("Tagihan pelanggan periode %s: %d tagihan dibuat%s.", periode, created, waInfo)
			}
			return fmt.Sprintf("Tagihan massal periode %s: %d tagihan dibuat%s.", periode, created, waInfo)
		}(),
		"created": created, "wa_queued": waQueued, "wa_skip": waSkip, "wa_failed": waFailed,
	})
}

func handleInvMassDefaultDue(w http.ResponseWriter, r *http.Request) {
	if requireCap(w, r, "invoices.mass") == nil {
		return
	}
	ctx := r.Context()
	m := readJSON(r)
	tgl := jInt(m, "batas_tgl")
	if tgl == 0 {
		tgl = 11
	}
	tgl = clampInt64(tgl, 1, 28)
	if err := saveSetting(ctx, "batas_bayar_tgl", strconv.FormatInt(tgl, 10)); err != nil {
		fail(w, 500, "Gagal menyimpan tanggal batas bayar: "+err.Error())
		return
	}
	okJSON(w, fmt.Sprintf("Tanggal jatuh tempo default disimpan: setiap tanggal %d.", tgl), nil)
}

// ---------- WA settings/templates/send ----------

func handleWaSettings(w http.ResponseWriter, r *http.Request) {
	if requireCap(w, r, "wa.settings") == nil {
		return
	}
	ctx := r.Context()
	m := readJSON(r)
	// frontend lama mengirim key "aksi" — terima keduanya agar tombol Tes bekerja
	if jStr(m, "action") == "test" || jStr(m, "aksi") == "test" {
		target := jStr(m, "test_target")
		if waNormalizePhone(target) == "" {
			fail(w, 400, "Nomor tes tidak valid.")
			return
		}
		res := waSend(ctx, 0, "tes", target, "Tes gateway WA GoBill: pesan ini menandakan konfigurasi benar.")
		writeJSON(w, 200, map[string]any{"success": res.OK, "message": res.Message})
		return
	}
	num := func(k, def string) string {
		if v, ok := m[k]; ok && v != nil {
			return fmt.Sprint(v)
		}
		return def
	}
	intIn := func(k string, def int64, min int64) int64 {
		v := jInt(m, k)
		if v == 0 {
			if _, ok := m[k]; !ok {
				return def
			}
		}
		if v < min {
			return min
		}
		return v
	}
	vals := map[string]string{
		"wa_enabled":        boolStr(jBool(m, "wa_enabled")),
		"wa_api_url":        strDef(jStr(m, "wa_api_url"), "http://127.0.0.1:3000"),
		"wa_api_token":      jStr(m, "wa_api_token"),
		"wa_device_id":      jStr(m, "wa_device_id"),
		"wa_delay_detik":    strconv.FormatInt(intIn("wa_delay_detik", 15, 0), 10),
		"wa_jitter_detik":   strconv.FormatInt(intIn("wa_jitter_detik", 10, 0), 10),
		"wa_max_per_run":    strconv.FormatInt(intIn("wa_max_per_run", 20, 1), 10),
		"wa_jam_mulai":      strDef(jStr(m, "wa_jam_mulai"), "07:00"),
		"wa_jam_selesai":    strDef(jStr(m, "wa_jam_selesai"), "21:00"),
		"wa_public_base":    jStr(m, "wa_public_base"),
		"wa_kwitansi_image": boolStr(jBool(m, "wa_kwitansi_image")),
	}
	_ = num
	for k, v := range vals {
		if err := saveSetting(ctx, k, v); err != nil {
			fail(w, 500, "Gagal menyimpan pengaturan WA: "+err.Error())
			return
		}
	}
	if err := saveSetting(ctx, "wa_mode", "gowa"); err != nil {
		fail(w, 500, "Gagal menyimpan pengaturan WA: "+err.Error())
		return
	}
	okJSON(w, "Pengaturan WA disimpan.", nil)
}

func boolStr(b bool) string {
	if b {
		return "1"
	}
	return "0"
}
func strDef(s, def string) string {
	if strings.TrimSpace(s) == "" {
		return def
	}
	return s
}

func handleWaTemplates(w http.ResponseWriter, r *http.Request) {
	if requireCap(w, r, "wa.templates") == nil {
		return
	}
	ctx := r.Context()
	m := readJSON(r)
	for _, k := range []string{"wa_tpl_tagihan", "wa_tpl_kwitansi", "wa_tpl_aktivasi", "wa_tpl_reminder", "wa_salam_list"} {
		if err := saveSetting(ctx, k, strings.TrimSpace(jStr(m, k))); err != nil {
			fail(w, 500, "Gagal menyimpan template: "+err.Error())
			return
		}
	}
	okJSON(w, "Template pesan disimpan.", nil)
}

func handleWaSendInvoice(w http.ResponseWriter, r *http.Request) {
	me := requireCap(w, r, "wa.send")
	if me == nil {
		return
	}
	ctx := r.Context()
	m := readJSON(r)
	iid := jInt(m, "invoice_id")
	inv, _ := queryOne(ctx, "SELECT i.*,c.nama_pelanggan,c.whatsapp,c.pppoe_username,c.router_id,c.package_id FROM invoices i JOIN customers c ON c.id=i.customer_id WHERE i.id=?", iid)
	if inv == nil {
		fail(w, 404, "Tagihan tidak ditemukan")
		return
	}
	phone := toStr(inv["whatsapp"])
	if waNormalizePhone(phone) == "" {
		writeJSON(w, 200, map[string]any{"success": true, "message": "Nomor WA pelanggan kosong/tidak valid."})
		return
	}
	paid := toStr(inv["status"]) == "paid" || toStr(inv["status"]) == "lunas"
	kind := "tagihan"
	if paid {
		kind = "kwitansi"
	}
	// kirim langsung (bukan antrean); sendKwitansiWA menambahkan suffix, kita map ke kontrak:
	suffix := sendKwitansiWA(ctx, inv, me, true)
	target := waNormalizePhone(phone)
	if strings.Contains(suffix, "terkirim") {
		writeJSON(w, 200, map[string]any{"success": true, "message": fmt.Sprintf("WA %s terkirim ke %s.", kind, target)})
		return
	}
	if strings.Contains(suffix, "gagal") {
		// ambil pesan gagal terakhir dari wa_logs
		msg := suffix
		writeJSON(w, 200, map[string]any{"success": false, "message": "Gagal kirim WA: " + strings.TrimSpace(strings.TrimPrefix(msg, " WA gagal:"))})
		return
	}
	writeJSON(w, 200, map[string]any{"success": false, "message": "Gagal kirim WA: gateway nonaktif"})
}

func handleWaSendReminder(w http.ResponseWriter, r *http.Request) {
	if requireCap(w, r, "wa.send") == nil {
		return
	}
	ctx := r.Context()
	m := readJSON(r)
	hari := int(jInt(m, "hari"))
	periode := jStr(m, "periode")
	if !periodeRe.MatchString(periode) {
		periode = ""
	}
	out, err := queueReminder(ctx, hari, periode)
	if err != nil {
		fail(w, 500, err.Error())
		return
	}
	msg := toStr(out["message"])
	if !waEnabled(ctx) {
		msg += " Catatan: gateway WhatsApp NONAKTIF, pesan baru terkirim setelah WA diaktifkan kembali."
	}
	writeJSON(w, 200, map[string]any{
		"success": true, "message": msg,
		"queued": out["queued"], "skipDup": out["skipDup"], "skipNoWa": out["skipNoWa"],
	})
}

func handleWaQueueProcess(w http.ResponseWriter, r *http.Request) {
	if requireCap(w, r, "wa.queue") == nil {
		return
	}
	ctx := r.Context()
	m := readJSON(r)
	res, err := processWaQueue(ctx, jBool(m, "force"))
	if err != nil {
		fail(w, 500, err.Error())
		return
	}
	out := map[string]any{"success": res.OK, "message": res.Message}
	if res.Skipped {
		out["sent"] = 0
		out["failed"] = 0
		out["skipped"] = true
	} else {
		out["sent"] = res.Sent
		out["failed"] = res.Failed
		out["processed"] = res.Processed
	}
	writeJSON(w, 200, out)
}

func handleGowaQr(w http.ResponseWriter, r *http.Request) {
	if requireCap(w, r, "wa.connect") == nil {
		return
	}
	ctx := r.Context()
	action := r.URL.Query().Get("action")
	if action == "" {
		action = "status"
	}
	switch action {
	case "status":
		// Polling status tidak boleh memanggil endpoint login GOWA karena akan
		// membuat QR baru setiap kali dipanggil.
		writeJSON(w, 200, map[string]any{
			"success": true, "mode": "gowa",
			"status": waGowaStatus(ctx),
		})
	case "image":
		link := r.URL.Query().Get("qr")
		if link == "" {
			fail(w, 400, "QR link kosong.")
			return
		}
		base := waBase(ctx)
		if base == "" {
			fail(w, 400, "Base URL GOWA belum diisi di Pengaturan WA.")
			return
		}
		if !sameOriginURL(link, base) {
			fail(w, 400, "QR link bukan dari GOWA.")
			return
		}
		b, ct, code, err := waFetchQRImage(ctx, link)
		if err != nil {
			fail(w, 502, "Gagal ambil gambar QR: "+err.Error())
			return
		}
		if code < 200 || code >= 300 {
			fail(w, 502, fmt.Sprintf("Gagal ambil gambar QR (HTTP %d)", code))
			return
		}
		if ct == "" {
			ct = "image/png"
		}
		w.Header().Set("Content-Type", ct)
		w.Header().Set("Cache-Control", "no-store")
		w.WriteHeader(200)
		_, _ = w.Write(b)
	case "logout", "stop":
		writeJSON(w, 200, map[string]any{"success": true, "mode": "gowa", "message": "Logout/hentikan device dari dashboard GOWA (GoBill hanya memakai API GOWA)."})
	default:
		res := waGowaQrLogin(ctx)
		if !isTrue(res["ok"]) {
			fail(w, 502, toStr(res["message"]))
			return
		}
		deviceID := waDeviceID(ctx)
		var dev any
		if deviceID != "" {
			dev = deviceID
		}
		if isTrue(res["already_logged_in"]) {
			writeJSON(w, 200, map[string]any{"success": true, "mode": "gowa", "device_id": dev, "already_logged_in": true, "message": "Sudah terhubung (sudah login). QR tidak diperlukan."})
			return
		}
		qrLink := toStr(res["qr_link"])
		writeJSON(w, 200, map[string]any{
			"success": true, "mode": "gowa", "device_id": dev,
			"qr_link": qrLink, "qr_duration": res["qr_duration"],
			"qr_image_url": "/api/gowa_qr?action=image&qr=" + url.QueryEscape(qrLink),
		})
	}
}

// ---------- Topologi / Remote / Cron ----------

func handleTopologi(w http.ResponseWriter, r *http.Request) {
	if requireCap(w, r, "topologi.manage") == nil {
		return
	}
	ctx := r.Context()
	m := readJSON(r)
	action := jStr(m, "action")
	id := jInt(m, "id")
	if action == "delete" {
		if execFail(w, ctx, "hapus ODP", "DELETE FROM odp WHERE id=?", id) {
			return
		}
		okJSON(w, "ODP dihapus.", nil)
		return
	}
	name := strings.TrimSpace(jStr(m, "nama_odp"))
	koord := strings.TrimSpace(jStr(m, "koordinat"))
	if name == "" {
		fail(w, 400, "Nama ODP wajib diisi.")
		return
	}
	var lat, lng any
	if mm := regexp.MustCompile(`^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$`).FindStringSubmatch(koord); mm != nil {
		la, _ := strconv.ParseFloat(mm[1], 64)
		lo, _ := strconv.ParseFloat(mm[2], 64)
		if la >= -90 && la <= 90 && lo >= -180 && lo <= 180 {
			lat, lng = la, lo
		}
	}
	if action == "edit" && id != 0 {
		if execFail(w, ctx, "ubah ODP", "UPDATE odp SET nama_odp=?,koordinat=?,latitude=?,longitude=? WHERE id=?", name, koord, lat, lng, id) {
			return
		}
		okJSON(w, fmt.Sprintf("ODP '%s' diperbarui.", name), nil)
		return
	}
	if execFail(w, ctx, "tambah ODP", "INSERT INTO odp (nama_odp,koordinat,latitude,longitude) VALUES (?,?,?,?)", name, koord, lat, lng) {
		return
	}
	okJSON(w, fmt.Sprintf("ODP '%s' ditambahkan.", name), nil)
}

func handleRemoteCustomer(w http.ResponseWriter, r *http.Request) {
	me := requireCap(w, r, "remote.customer")
	if me == nil {
		return
	}
	ctx := r.Context()
	m := readJSON(r)
	cid := jInt(m, "customer_id")
	username := jStr(m, "username")
	routerID := jInt(m, "router_id")
	var targetIP string
	var pppoe string
	var router map[string]any
	if cid != 0 {
		c, _ := queryOne(ctx, "SELECT * FROM customers WHERE id=?", cid)
		if c == nil {
			writeJSON(w, 200, map[string]any{"success": false, "message": "Pelanggan tidak ditemukan."})
			return
		}
		pppoe = toStr(c["pppoe_username"])
		targetIP = toStr(c["ip"])
		if toInt64(c["router_id"]) == 0 {
			writeJSON(w, 200, map[string]any{"success": false, "message": "Router pelanggan belum diset."})
			return
		}
		if targetIP == "" {
			writeJSON(w, 200, map[string]any{"success": false, "message": "IP pelanggan belum tersinkron (pelanggan offline?). Jalankan sinkronisasi dulu."})
			return
		}
		routerID = toInt64(c["router_id"])
	} else if username != "" && routerID != 0 {
		pppoe = username
	} else {
		writeJSON(w, 200, map[string]any{"success": false, "message": "Parameter tidak valid."})
		return
	}
	row, _ := queryOne(ctx, "SELECT * FROM routers WHERE id=?", routerID)
	if row == nil {
		writeJSON(w, 200, map[string]any{"success": false, "message": "Router tidak ditemukan."})
		return
	}
	router = row
	if cid == 0 {
		// IP dari sesi aktif
		api := routerROS(decryptRouter(router), 5*time.Second)
		if !api.connect() {
			writeJSON(w, 200, map[string]any{"success": false, "message": fmt.Sprintf("Gagal konek ke MikroTik %s", toStr(router["ip_address"]))})
			return
		}
		act, _ := api.comm("/ppp/active/print", map[string]string{"?name": username}, []string{"?name"})
		api.disconnect()
		found := false
		for _, s := range act {
			if toStr(s["name"]) == username {
				targetIP = toStr(s["address"])
				found = true
			}
		}
		if !found || targetIP == "" {
			writeJSON(w, 200, map[string]any{"success": false, "message": fmt.Sprintf("Session %s tidak aktif saat ini.", username)})
			return
		}
	}
	res, err := remoteNatForward(ctx, router, pppoe, targetIP, me.Username)
	if err != nil {
		writeJSON(w, 200, map[string]any{"success": false, "message": err.Error()})
		return
	}
	writeJSON(w, 200, res)
}

// ponytail: reverse-proxy ke modem pelanggan via server GoBill. Target dipilih di
// remoteNatForward: IP pelanggan bila terjangkau, atau NAT router (ProxyHost:ProxyPort)
// bila pelanggan di balik tunnel. Batas: rewrite aset hanya pola ="..." / ='...'.
func handleRemoteProxy(w http.ResponseWriter, r *http.Request) {
	me := requireCap(w, r, "remote.customer")
	if me == nil {
		return
	}
	rid, _ := strconv.ParseInt(r.PathValue("id"), 10, 64)
	remoteLocks.Lock()
	l, locked := remoteLocks.m[rid]
	remoteLocks.Unlock()
	if !locked || !lockAlive(l) || (l.User != me.Username && me.Role != "super_admin") {
		writeJSON(w, 403, map[string]any{"success": false, "message": "Sesi remote tidak aktif. Klik Remote dulu."})
		return
	}
	targetIP := l.TargetIP
	if targetIP == "" {
		writeJSON(w, 400, map[string]any{"success": false, "message": "IP pelanggan belum tersinkron."})
		return
	}
	host, port := targetIP, "80"
	if l.ProxyHost != "" && l.ProxyPort > 0 {
		host, port = l.ProxyHost, strconv.Itoa(l.ProxyPort)
	}
	target := &url.URL{Scheme: "http", Host: net.JoinHostPort(host, port)}
	proxy := httputil.NewSingleHostReverseProxy(target)
	origDirector := proxy.Director
	prefix := "/api/remote_proxy/" + r.PathValue("id")
	proxy.Director = func(req *http.Request) {
		origDirector(req)
		req.URL.Path = strings.TrimPrefix(req.URL.Path, prefix)
		if req.URL.Path == "" {
			req.URL.Path = "/"
		}
		req.Host = host
	}
	proxy.ModifyResponse = func(res *http.Response) error {
		if !strings.Contains(res.Header.Get("Content-Type"), "text/html") {
			return nil
		}
		b, err := io.ReadAll(res.Body)
		if err != nil {
			return err
		}
		_ = res.Body.Close()
		s := strings.ReplaceAll(string(b), `="/`, `="`+prefix+`/`)
		s = strings.ReplaceAll(s, `='/`, `='`+prefix+`/`)
		res.Body = io.NopCloser(strings.NewReader(s))
		res.ContentLength = int64(len(s))
		res.Header.Set("Content-Length", strconv.Itoa(len(s)))
		return nil
	}
	proxy.ErrorHandler = func(rw http.ResponseWriter, req *http.Request, err error) {
		writeJSON(rw, 502, map[string]any{"success": false, "message": "Gagal menghubungi modem pelanggan (" + net.JoinHostPort(host, port) + "): " + err.Error()})
	}
	proxy.ServeHTTP(w, r)
}

func handleRemoteRelease(w http.ResponseWriter, r *http.Request) {
	me := requireCap(w, r, "remote.customer")
	if me == nil {
		return
	}
	m := readJSON(r)
	rid := jInt(m, "router_id")
	remoteLocks.Lock()
	l, locked := remoteLocks.m[rid]
	if locked && !lockAlive(l) {
		delete(remoteLocks.m, rid)
		locked = false
	}
	remoteLocks.Unlock()
	if locked && l.User != me.Username && me.Role != "super_admin" {
		writeJSON(w, 200, map[string]any{"success": false, "locked": true, "message": fmt.Sprintf("Remote router ini sedang dipakai %s sejak %s. Hanya pemilik lock atau super_admin yang bisa melepasnya.", l.User, l.Since.Format("15:04"))})
		return
	}
	remoteLocks.Lock()
	delete(remoteLocks.m, rid)
	remoteLocks.Unlock()
	writeJSON(w, 200, map[string]any{"success": true, "message": "Remote selesai. Lock dilepas, rule NAT tetap statis di router."})
}

func handleCron(w http.ResponseWriter, r *http.Request) {
	if requireCap(w, r, "cron.run") == nil {
		return
	}
	ctx := r.Context()
	m := readJSON(r)
	if jStr(m, "action") == "run" {
		key := jStr(m, "key")
		found := false
		for _, d := range cronDefs {
			if d.Key == key {
				found = true
			}
		}
		if !found {
			writeJSON(w, 200, map[string]any{"success": false, "message": "Job tidak ditemukan."})
			return
		}
		out, err := cronRunJob(ctx, key)
		if err != nil {
			if err.Error() == "Job sedang berjalan." {
				writeJSON(w, 200, map[string]any{"success": false, "message": "Job sedang berjalan."})
				return
			}
			writeJSON(w, 200, map[string]any{"success": false, "message": "Job gagal."})
			return
		}
		resp := map[string]any{"success": true, "message": "Job selesai."}
		for k, v := range out {
			resp[k] = v
		}
		if toStr(resp["message"]) == "" {
			resp["message"] = "Job selesai."
		}
		writeJSON(w, 200, resp)
		return
	}
	for _, d := range cronDefs {
		ek := "cron_" + d.Key + "_enabled"
		ik := "cron_" + d.Key + "_interval_min"
		if _, ok := m[ek]; ok {
			if err := saveSetting(ctx, ek, boolStr(jBool(m, ek))); err != nil {
				fail(w, 500, "Gagal menyimpan pengaturan cron: "+err.Error())
				return
			}
		}
		if _, ok := m[ik]; ok {
			n := jInt(m, ik)
			if n < 1 {
				n = 1
			}
			if err := saveSetting(ctx, ik, strconv.FormatInt(n, 10)); err != nil {
				fail(w, 500, "Gagal menyimpan pengaturan cron: "+err.Error())
				return
			}
		}
	}
	okJSON(w, "Pengaturan cron disimpan.", nil)
}

// ---------- GET data baru ----------

func handleMe(w http.ResponseWriter, r *http.Request) {
	u := requireUser(w, r)
	if u == nil {
		return
	}
	ctx := r.Context()
	countInv := func(where string) int64 {
		row, _ := queryOne(ctx, "SELECT COUNT(*) as c FROM invoices i "+where)
		if row == nil {
			return 0
		}
		return toInt64(row["c"])
	}
	var berjalanWhere, nunggakWhere string
	if usePG {
		berjalanWhere = "WHERE i.status NOT IN ('paid','lunas') AND (i.batas_bayar::date >= CURRENT_DATE)"
		nunggakWhere = "WHERE i.status NOT IN ('paid','lunas') AND (i.batas_bayar::date < CURRENT_DATE)"
	} else {
		berjalanWhere = "WHERE i.status NOT IN ('paid','lunas') AND substr(i.batas_bayar,1,10) >= date('now','localtime')"
		nunggakWhere = "WHERE i.status NOT IN ('paid','lunas') AND substr(i.batas_bayar,1,10) < date('now','localtime')"
	}
	perms := []string{}
	for _, c := range capabilityRegistry {
		if hasCapability(u, c.Key) {
			perms = append(perms, c.Key)
		}
	}
	writeJSON(w, 200, map[string]any{"success": true, "user": map[string]any{"id": u.ID, "username": u.Username, "name": u.Name, "role": u.Role}, "permissions": perms, "permissionDefs": permissionDefs(), "invoiceCounts": map[string]any{"berjalan": countInv(berjalanWhere), "nunggak": countInv(nunggakWhere)}})
}

// Nama & logo aplikasi statis — tidak dapat diubah dari frontend/DB.
const (
	staticAppName = "Gobill"
	staticAppLogo = "/assets/img/app-logo.webp?v=2"
)

func handlePublicSettings(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, 200, map[string]any{
		"success":  true,
		"app_name": staticAppName,
		"app_logo": staticAppLogo,
	})
}

func countWhere(ctx context.Context, where string) int64 {
	row, _ := queryOne(ctx, "SELECT COUNT(*) as c FROM customers "+where)
	if row == nil {
		return 0
	}
	return toInt64(row["c"])
}

func handleDashboard(w http.ResponseWriter, r *http.Request) {
	if requireCap(w, r, "dashboard") == nil {
		return
	}
	ctx := r.Context()
	writeJSON(w, 200, map[string]any{
		"success":      true,
		"aktif":        countWhere(ctx, "WHERE status='aktif'"),
		"isolir":       countWhere(ctx, "WHERE status='isolir'"),
		"online":       countWhere(ctx, "WHERE status_koneksi='online'"),
		"offlineAktif": countWhere(ctx, "WHERE status_koneksi='offline' AND status='aktif'"),
	})
}

func handleCustomersList(w http.ResponseWriter, r *http.Request) {
	if requireCap(w, r, "customers.view") == nil {
		return
	}
	ctx := r.Context()
	q := r.URL.Query()
	status := q.Get("status")
	koneksi := q.Get("koneksi")
	kata := strings.TrimSpace(q.Get("q"))
	where := []string{}
	params := []any{}
	if status == "aktif" || status == "isolir" {
		where = append(where, "c.status = ?")
		params = append(params, status)
	}
	if koneksi == "online" || koneksi == "offline" {
		where = append(where, "c.status_koneksi = ?")
		params = append(params, koneksi)
	}
	if kata != "" {
		like := "%" + regexp.MustCompile(`[%_\\]`).ReplaceAllString(kata, `\$0`) + "%"
		where = append(where, "(c.nama_pelanggan ILIKE ? ESCAPE '\\' OR c.pppoe_username ILIKE ? ESCAPE '\\' OR c.whatsapp ILIKE ? ESCAPE '\\' OR c.alamat ILIKE ? ESCAPE '\\')")
		params = append(params, like, like, like, like)
	}
	whereSql := ""
	if len(where) > 0 {
		whereSql = " WHERE " + strings.Join(where, " AND ")
	}
	perPage := 25
	page := 1
	if p := q.Get("page"); p != "" {
		if n, err := strconv.Atoi(p); err == nil && n > 0 {
			page = n
		}
	}
	cntRow, _ := queryOne(ctx, "SELECT COUNT(*) as c FROM customers c"+whereSql, params...)
	total := int64(0)
	if cntRow != nil {
		total = toInt64(cntRow["c"])
	}
	totalPages := int((total + int64(perPage) - 1) / int64(perPage))
	if totalPages < 1 {
		totalPages = 1
	}
	if page > totalPages {
		page = totalPages
	}
	offset := (page - 1) * perPage
	allParams := append(append([]any{}, params...), perPage, offset)
	rows, _ := queryAll(ctx, "SELECT c.*, p.nama_paket as package_name, p.harga as package_price, r.lokasi_site as router_name FROM customers c LEFT JOIN packages p ON p.id=c.package_id LEFT JOIN routers r ON r.id=c.router_id"+whereSql+" ORDER BY c.id DESC LIMIT ? OFFSET ?", allParams...)
	routers, _ := queryAll(ctx, "SELECT * FROM routers ORDER BY lokasi_site ASC, id DESC")
	packages, _ := queryAll(ctx, "SELECT * FROM packages ORDER BY nama_paket ASC")
	writeJSON(w, 200, map[string]any{
		"success": true, "rows": emptySlice(rows), "total": total, "page": page, "perPage": perPage,
		"routers": stripPasswords(emptySlice(routers)), "packages": emptySlice(packages),
	})
}

func handleCustomerDetail(w http.ResponseWriter, r *http.Request) {
	me := requireCap(w, r, "customers.view")
	if me == nil {
		return
	}
	ctx := r.Context()
	cid := toInt64(r.URL.Query().Get("id"))
	c, _ := queryOne(ctx, "SELECT c.*, p.nama_paket as package_name, p.harga as package_price, p.profile_mikrotik as package_profile, r.lokasi_site as router_name, r.ip_address as router_ip FROM customers c LEFT JOIN packages p ON p.id=c.package_id LEFT JOIN routers r ON r.id=c.router_id WHERE c.id=?", cid)
	if c == nil {
		fail(w, 404, "Pelanggan tidak ditemukan.")
		return
	}
	var invoices []map[string]any
	if hasCapability(me, "invoices.view") {
		invoices, _ = queryAll(ctx, "SELECT i.*, py.tanggal_bayar, u.name AS admin_name FROM invoices i LEFT JOIN payments py ON py.id=(SELECT MAX(p2.id) FROM payments p2 WHERE p2.invoice_id=i.id) LEFT JOIN users u ON u.id=py.diproses_oleh WHERE i.customer_id=? ORDER BY i.batas_bayar DESC, i.id DESC", cid)
	}
	routers, _ := queryAll(ctx, "SELECT * FROM routers ORDER BY lokasi_site ASC, id DESC")
	packages, _ := queryAll(ctx, "SELECT * FROM packages ORDER BY nama_paket ASC")
	writeJSON(w, 200, map[string]any{
		"success": true, "customer": c, "invoices": emptySlice(invoices),
		"routers": stripPasswords(emptySlice(routers)), "packages": emptySlice(packages),
	})
}

func handleRegisterData(w http.ResponseWriter, r *http.Request) {
	if requireCap(w, r, "customers.register") == nil {
		return
	}
	ctx := r.Context()
	packages, _ := queryAll(ctx, "SELECT * FROM packages ORDER BY nama_paket ASC")
	routers, _ := queryAll(ctx, "SELECT * FROM routers ORDER BY lokasi_site ASC")
	writeJSON(w, 200, map[string]any{"success": true, "packages": emptySlice(packages), "routers": stripPasswords(emptySlice(routers))})
}

func handlePackagesData(w http.ResponseWriter, r *http.Request) {
	if requireCap(w, r, "packages.view") == nil {
		return
	}
	ctx := r.Context()
	rows, _ := queryAll(ctx, "SELECT * FROM packages ORDER BY harga ASC")
	profiles, source, errStr, _ := getMikrotikPppProfiles(ctx)
	var errVal any
	if errStr != "" {
		errVal = errStr
	}
	writeJSON(w, 200, map[string]any{
		"success": true, "rows": emptySlice(rows),
		"profiles": profiles, "source": source, "error": errVal,
	})
}

func handleRoutersData(w http.ResponseWriter, r *http.Request) {
	if requireCap(w, r, "routers.view") == nil {
		return
	}
	ctx := r.Context()
	rows, _ := queryAll(ctx, "SELECT id,lokasi_site,ip_address,api_username,api_port,remote_port,status,last_check FROM routers ORDER BY id DESC")
	writeJSON(w, 200, map[string]any{"success": true, "rows": emptySlice(rows)})
}

func handleUsersData(w http.ResponseWriter, r *http.Request) {
	me := requireCap(w, r, "users.view")
	if me == nil {
		return
	}
	ctx := r.Context()
	rows, _ := queryAll(ctx, "SELECT id,username,name,role,permissions FROM users ORDER BY id ASC")
	writeJSON(w, 200, map[string]any{"success": true, "rows": emptySlice(rows), "meId": me.ID, "canManage": hasCapability(me, "users.manage")})
}

func handleInvoicesData(w http.ResponseWriter, r *http.Request) {
	if requireCap(w, r, "invoices.view") == nil {
		return
	}
	ctx := r.Context()
	filter := r.URL.Query().Get("filter")
	if filter != "berjalan" && filter != "lunas" && filter != "nunggak" {
		filter = ""
	}
	where := ""
	if filter == "berjalan" {
		where = "WHERE i.status NOT IN ('paid','lunas') AND substr(i.batas_bayar,1,10) >= CURRENT_DATE"
		if usePG {
			where = "WHERE i.status NOT IN ('paid','lunas') AND (i.batas_bayar::date >= CURRENT_DATE)"
		} else {
			where = "WHERE i.status NOT IN ('paid','lunas') AND substr(i.batas_bayar,1,10) >= date('now','localtime')"
		}
	} else if filter == "lunas" {
		where = "WHERE i.status IN ('paid','lunas')"
	} else if filter == "nunggak" {
		if usePG {
			where = "WHERE i.status NOT IN ('paid','lunas') AND (i.batas_bayar::date < CURRENT_DATE)"
		} else {
			where = "WHERE i.status NOT IN ('paid','lunas') AND substr(i.batas_bayar,1,10) < date('now','localtime')"
		}
	}
	// filterSql: where kosong + condList -> WHERE; where ada -> AND...
	condList := []string{}
	params := []any{}
	if qStr := strings.TrimSpace(r.URL.Query().Get("q")); qStr != "" {
		condList = append(condList, "(c.nama_pelanggan ILIKE ? ESCAPE '\\' OR i.nomor_tagihan ILIKE ? ESCAPE '\\' OR c.whatsapp ILIKE ? ESCAPE '\\')")
		like := "%" + escapeLike(qStr) + "%"
		params = append(params, like, like, like)
	}
	if periode := r.URL.Query().Get("periode"); periodeRe.MatchString(periode) {
		condList = append(condList, "i.periode_bulan = ?")
		params = append(params, periode)
	}
	filterSql := where
	if len(condList) > 0 {
		if filterSql == "" {
			filterSql = "WHERE " + strings.Join(condList, " AND ")
		} else {
			filterSql += " AND " + strings.Join(condList, " AND ")
		}
	}
	perPage := 25
	page := 1
	if p := r.URL.Query().Get("page"); p != "" {
		if n, err := strconv.Atoi(p); err == nil && n > 0 {
			page = n
		}
	}
	cnt, _ := queryOne(ctx, "SELECT COUNT(*) as c FROM invoices i JOIN customers c ON c.id=i.customer_id LEFT JOIN payments py ON py.id=(SELECT MAX(p2.id) FROM payments p2 WHERE p2.invoice_id=i.id) LEFT JOIN users u ON u.id=py.diproses_oleh "+filterSql, params...)
	total := int64(0)
	if cnt != nil {
		total = toInt64(cnt["c"])
	}
	totalPages := int((total + int64(perPage) - 1) / int64(perPage))
	if totalPages < 1 {
		totalPages = 1
	}
	if page > totalPages {
		page = totalPages
	}
	offset := (page - 1) * perPage
	rowParams := append(append([]any{}, params...), perPage, offset)
	rows, _ := queryAll(ctx, "SELECT i.*, c.nama_pelanggan AS cname, py.tanggal_bayar, py.metode, u.name AS admin_name FROM invoices i JOIN customers c ON c.id=i.customer_id LEFT JOIN payments py ON py.id=(SELECT MAX(p2.id) FROM payments p2 WHERE p2.invoice_id=i.id) LEFT JOIN users u ON u.id=py.diproses_oleh "+filterSql+" ORDER BY i.batas_bayar DESC, i.id DESC LIMIT ? OFFSET ?", rowParams...)
	var totalHariIni any
	if filter == "lunas" {
		var row map[string]any
		if usePG {
			row, _ = queryOne(ctx, "SELECT COALESCE(SUM(nominal_bayar),0) as s FROM payments WHERE (tanggal_bayar::date = CURRENT_DATE)")
		} else {
			row, _ = queryOne(ctx, "SELECT COALESCE(SUM(nominal_bayar),0) as s FROM payments WHERE substr(tanggal_bayar,1,10)=date('now','localtime')")
		}
		if row != nil {
			totalHariIni = toFloat(row["s"])
		} else {
			totalHariIni = float64(0)
		}
	}
	// summary & periodes (selalu: kartu ringkasan + dropdown periode di UI)
	sumQ := func(where2 string) (int64, float64) {
		row, _ := queryOne(ctx, "SELECT COUNT(*) as c, COALESCE(SUM(i.total_tagihan),0) as s FROM invoices i "+where2)
		if row == nil {
			return 0, 0
		}
		return toInt64(row["c"]), toFloat(row["s"])
	}
	var wBerjalan, wJatuh, wNunggak string
	if usePG {
		wBerjalan = "WHERE i.status NOT IN ('paid','lunas') AND (i.batas_bayar::date >= CURRENT_DATE)"
		wJatuh = "WHERE i.status NOT IN ('paid','lunas') AND (i.batas_bayar::date >= CURRENT_DATE) AND (i.batas_bayar::date <= CURRENT_DATE + 7)"
		wNunggak = "WHERE i.status NOT IN ('paid','lunas') AND (i.batas_bayar::date < CURRENT_DATE)"
	} else {
		wBerjalan = "WHERE i.status NOT IN ('paid','lunas') AND substr(i.batas_bayar,1,10) >= date('now','localtime')"
		wJatuh = "WHERE i.status NOT IN ('paid','lunas') AND substr(i.batas_bayar,1,10) >= date('now','localtime') AND substr(i.batas_bayar,1,10) <= date('now','localtime','+7 days')"
		wNunggak = "WHERE i.status NOT IN ('paid','lunas') AND substr(i.batas_bayar,1,10) < date('now','localtime')"
	}
	bc, bt := sumQ(wBerjalan)
	jc, jt := sumQ(wJatuh)
	nc, nt := sumQ(wNunggak)
	var nunggakPelangganRow map[string]any
	if usePG {
		nunggakPelangganRow, _ = queryOne(ctx, "SELECT COUNT(DISTINCT customer_id) as c FROM invoices i WHERE i.status NOT IN ('paid','lunas') AND (i.batas_bayar::date < CURRENT_DATE)")
	} else {
		nunggakPelangganRow, _ = queryOne(ctx, "SELECT COUNT(DISTINCT customer_id) as c FROM invoices i WHERE i.status NOT IN ('paid','lunas') AND substr(i.batas_bayar,1,10) < date('now','localtime')")
	}
	var nunggakPelanggan int64
	if nunggakPelangganRow != nil {
		nunggakPelanggan = toInt64(nunggakPelangganRow["c"])
	}
	var lunasHariIni float64
	{
		var row map[string]any
		if usePG {
			row, _ = queryOne(ctx, "SELECT COALESCE(SUM(nominal_bayar),0) as s FROM payments WHERE (tanggal_bayar::date = CURRENT_DATE)")
		} else {
			row, _ = queryOne(ctx, "SELECT COALESCE(SUM(nominal_bayar),0) as s FROM payments WHERE substr(tanggal_bayar,1,10)=date('now','localtime')")
		}
		if row != nil {
			lunasHariIni = toFloat(row["s"])
		}
	}
	periodeRows, _ := queryAll(ctx, "SELECT DISTINCT periode_bulan as p FROM invoices ORDER BY periode_bulan DESC")
	periodes := []string{}
	for _, pr := range periodeRows {
		periodes = append(periodes, toStr(pr["p"]))
	}
	summary := map[string]any{
		"berjalanCount": bc, "berjalanTotal": bt,
		"jatuhTempoCount": jc, "jatuhTempoTotal": jt,
		"nunggakCount": nc, "nunggakTotal": nt, "nunggakPelanggan": nunggakPelanggan,
		"lunasHariIni": lunasHariIni,
	}
	writeJSON(w, 200, map[string]any{
		"success": true, "rows": emptySlice(rows), "total": total, "page": page, "perPage": perPage, "totalHariIni": totalHariIni,
		"summary": summary, "periodes": periodes,
	})
}

func handleInvoicesMassData(w http.ResponseWriter, r *http.Request) {
	if requireCap(w, r, "invoices.mass") == nil {
		return
	}
	ctx := r.Context()
	q := r.URL.Query()
	periode := q.Get("periode")
	if !periodeRe.MatchString(periode) {
		periode = monthLocal()
	}
	scope := q.Get("scope")
	if scope != "aktif" && scope != "isolir" && scope != "semua" {
		scope = "aktif"
	}
	tglDefault := int(clampInt64(toInt64(getSetting(ctx, "batas_bayar_tgl", "11")), 1, 28))
	batas := q.Get("batas")
	if !dateRe.MatchString(batas) {
		batas = fmt.Sprintf("%s-%02d", periode, tglDefault)
	}
	prows, _ := queryAll(ctx, "SELECT DISTINCT periode_bulan FROM invoices ORDER BY periode_bulan DESC LIMIT 24")
	optsMap := map[string]bool{}
	opts := []string{}
	for _, row := range prows {
		p := toStr(row["periode_bulan"])
		if !optsMap[p] {
			optsMap[p] = true
			opts = append(opts, p)
		}
	}
	if !optsMap[monthLocal()] {
		opts = append(opts, monthLocal())
	}
	sort.Sort(sort.Reverse(sort.StringSlice(opts)))
	inScope := "('aktif')"
	if scope == "isolir" {
		inScope = "('isolir')"
	} else if scope == "semua" {
		inScope = "('aktif','isolir')"
	}
	belum, _ := queryAll(ctx, fmt.Sprintf("SELECT c.id, c.nama_pelanggan, c.whatsapp, c.status as cstatus, p.nama_paket, p.harga FROM customers c JOIN packages p ON p.id=c.package_id WHERE c.status IN %s AND NOT EXISTS (SELECT 1 FROM invoices i WHERE i.customer_id=c.id AND i.periode_bulan=?) ORDER BY c.nama_pelanggan", inScope), periode)
	belumTotal := float64(0)
	for _, b := range belum {
		belumTotal += toFloat(b["harga"])
	}
	writeJSON(w, 200, map[string]any{
		"success": true, "periode": periode, "batas": batas, "scope": scope,
		"opts": opts, "tglDefault": tglDefault,
		"waOn": waEnabled(ctx), "count": len(belum), "belum": emptySlice(belum), "belumTotal": belumTotal,
	})
}

func handleTopologiData(w http.ResponseWriter, r *http.Request) {
	if requireCap(w, r, "topologi.view") == nil {
		return
	}
	ctx := r.Context()
	rows, _ := queryAll(ctx, "SELECT * FROM odp ORDER BY nama_odp ASC")
	writeJSON(w, 200, map[string]any{"success": true, "rows": emptySlice(rows)})
}

type unmanagedScanCache struct {
	mu         sync.Mutex
	scanMu     sync.Mutex
	at         time.Time
	lastForced time.Time
	rows       []map[string]any
	down       []string
	routerCnt  int
}

var unmanagedCache unmanagedScanCache
var unmanagedCacheTTL = 45 * time.Second
var unmanagedRefreshCooldown = 15 * time.Second

// cachedUnmanaged mengembalikan hasil scan yang masih segar dari cache.
func cachedUnmanaged() ([]map[string]any, []string, int, bool) {
	unmanagedCache.mu.Lock()
	defer unmanagedCache.mu.Unlock()
	if time.Since(unmanagedCache.at) < unmanagedCacheTTL && unmanagedCache.at.Year() > 1 {
		return unmanagedCache.rows, unmanagedCache.down, unmanagedCache.routerCnt, true
	}
	return nil, nil, 0, false
}

// canForceUnmanagedRefresh: hanya pengguna dengan routers.manage yang boleh memaksa scan ulang.
func canForceUnmanagedRefresh(u *SessionUser) bool {
	return hasCapability(u, "routers.manage")
}

func handleUnmanagedData(w http.ResponseWriter, r *http.Request) {
	me := requireCap(w, r, "unmanaged.view")
	if me == nil {
		return
	}
	ctx := r.Context()
	// Cache hasil scan 45 dtk: pagination & buka-ulang halaman tidak menembak
	// semua router berulang kali. Query ?refresh=1 memaksa scan baru hanya untuk
	// pengguna yang berwenang dan tetap dibatasi cooldown.
	force := r.URL.Query().Get("refresh") == "1" && canForceUnmanagedRefresh(me)
	if !force {
		if cRows, cDown, cCnt, ok := cachedUnmanaged(); ok {
			writeUnmanagedPage(w, r, cRows, cDown, cCnt)
			return
		}
	}
	// Serialisasi scan agar request bersamaan tidak menembak semua router paralel.
	unmanagedCache.scanMu.Lock()
	defer unmanagedCache.scanMu.Unlock()
	if force {
		unmanagedCache.mu.Lock()
		tooSoon := time.Since(unmanagedCache.lastForced) < unmanagedRefreshCooldown
		hasCache := unmanagedCache.at.Year() > 1
		if tooSoon && hasCache {
			cRows, cDown, cCnt := unmanagedCache.rows, unmanagedCache.down, unmanagedCache.routerCnt
			unmanagedCache.mu.Unlock()
			writeUnmanagedPage(w, r, cRows, cDown, cCnt)
			return
		}
		unmanagedCache.lastForced = time.Now()
		unmanagedCache.mu.Unlock()
	} else if cRows, cDown, cCnt, ok := cachedUnmanaged(); ok {
		writeUnmanagedPage(w, r, cRows, cDown, cCnt)
		return
	}
	routers, _ := queryAll(ctx, "SELECT * FROM routers ORDER BY lokasi_site ASC")
	pppoeRows, _ := queryAll(ctx, "SELECT pppoe_username FROM customers WHERE pppoe_username IS NOT NULL AND pppoe_username != ''")
	known := map[string]bool{}
	for _, row := range pppoeRows {
		known[toStr(row["pppoe_username"])] = true
	}
	outRows := []map[string]any{}
	down := []string{}
	for _, raw := range routers {
		router := decryptRouter(raw)
		api := routerROS(router, 5*time.Second)
		if !api.connect() {
			site := toStr(router["lokasi_site"])
			if site == "" {
				site = toStr(router["ip_address"])
			}
			down = append(down, site)
			continue
		}
		active, err := api.comm("/ppp/active/print", nil, nil)
		api.disconnect()
		if err != nil {
			site := toStr(router["lokasi_site"])
			if site == "" {
				site = toStr(router["ip_address"])
			}
			down = append(down, site)
			continue
		}
		for _, s := range active {
			name := toStr(s["name"])
			if name != "" && !known[name] && !isTrue(s["!trap"]) {
				ip := toStr(s["address"])
				if ip == "" {
					ip = "-"
				}
				svc := toStr(s["service"])
				if svc == "" {
					svc = "-"
				}
				up := toStr(s["uptime"])
				if up == "" {
					up = "-"
				}
				outRows = append(outRows, map[string]any{
					"router_id": toInt64(router["id"]),
					"router_name": func() string {
						sn := toStr(router["lokasi_site"])
						if sn == "" {
							return toStr(router["ip_address"])
						}
						return sn
					}(),
					"username": name, "ip": ip, "service": svc, "uptime": up,
				})
			}
		}
	}
	unmanagedCache.mu.Lock()
	unmanagedCache.rows, unmanagedCache.down, unmanagedCache.routerCnt, unmanagedCache.at = outRows, down, len(routers), time.Now()
	unmanagedCache.mu.Unlock()
	writeUnmanagedPage(w, r, outRows, down, len(routers))
}

func writeUnmanagedPage(w http.ResponseWriter, r *http.Request, outRows []map[string]any, down []string, routerCount int) {
	total := len(outRows)
	perPage := 25
	page := 1
	if pStr := r.URL.Query().Get("page"); pStr != "" {
		if n, err := strconv.Atoi(pStr); err == nil && n > 0 {
			page = n
		}
	}
	totalPages := (total + perPage - 1) / perPage
	if totalPages < 1 {
		totalPages = 1
	}
	if page > totalPages {
		page = totalPages
	}
	start := (page - 1) * perPage
	end := start + perPage
	if end > total {
		end = total
	}
	pageRows := outRows[start:end]
	if pageRows == nil {
		pageRows = []map[string]any{}
	}
	writeJSON(w, 200, map[string]any{"success": true, "rows": pageRows, "down": down, "routerCount": routerCount, "total": total, "page": page, "perPage": perPage})
}

var hariID = []string{"Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"}
var bulanID = []string{"", "Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"}

func hariTanggalID(days int) string {
	t := time.Now().AddDate(0, 0, days)
	return fmt.Sprintf("%s, %d %s %d", hariID[int(t.Weekday())], t.Day(), bulanID[int(t.Month())], t.Year())
}

func handleReminderData(w http.ResponseWriter, r *http.Request) {
	if requireCap(w, r, "invoices.view") == nil {
		return
	}
	ctx := r.Context()
	q := r.URL.Query()
	hari := 0
	if v, err := strconv.Atoi(q.Get("hari")); err == nil {
		hari = v
	}
	if hari < 0 {
		hari = 0
	}
	if hari > 60 {
		hari = 60
	}
	periode := q.Get("periode")
	if !periodeRe.MatchString(periode) {
		periode = ""
	}
	prows, _ := queryAll(ctx, "SELECT DISTINCT periode_bulan FROM invoices ORDER BY periode_bulan DESC LIMIT 24")
	periodes := []map[string]any{}
	for _, row := range prows {
		periodes = append(periodes, map[string]any{"periode_bulan": row["periode_bulan"]})
	}
	sqlQ := "SELECT i.id, i.nomor_tagihan, i.total_tagihan, i.batas_bayar, i.periode_bulan, c.id AS cid, c.nama_pelanggan AS cname, c.whatsapp, (SELECT 1 FROM wa_queue w WHERE w.status='pending' AND w.customer_id=i.customer_id AND w.pesan ILIKE '%'||i.nomor_tagihan||'%' LIMIT 1) AS wa_pending FROM invoices i JOIN customers c ON c.id=i.customer_id WHERE i.status NOT IN ('paid','lunas') AND date(i.batas_bayar)=date('now','localtime','+' || ? || ' day')"
	params := []any{hari}
	if periode != "" {
		sqlQ += " AND i.periode_bulan=?"
		params = append(params, periode)
	}
	sqlQ += " ORDER BY c.nama_pelanggan"
	rows, _ := queryAll(ctx, sqlQ, params...)
	reminderPending := 0
	for _, row := range rows {
		if row["wa_pending"] != nil {
			reminderPending++
		}
	}
	waPendingRow, _ := queryOne(ctx, "SELECT COUNT(*) as c FROM wa_queue WHERE status='pending'")
	waPending := int64(0)
	if waPendingRow != nil {
		waPending = toInt64(waPendingRow["c"])
	}
	writeJSON(w, 200, map[string]any{
		"success": true, "hari": hari, "periode": periode, "periodes": periodes,
		"rows": emptySlice(rows), "waOn": waEnabled(ctx), "waPending": waPending,
		"reminderPending": reminderPending, "hariTanggal": hariTanggalID(hari),
	})
}

func handleProfileData(w http.ResponseWriter, r *http.Request) {
	u := requireUser(w, r)
	if u == nil {
		return
	}
	writeJSON(w, 200, map[string]any{
		"success": true,
		"user":    map[string]any{"id": u.ID, "username": u.Username, "name": u.Name, "role": u.Role},
		"appName": staticAppName, "appLogo": staticAppLogo, "isAdmin": hasCapability(u, "users.view"),
	})
}

func handleCronData(w http.ResponseWriter, r *http.Request) {
	if requireCap(w, r, "cron.view") == nil {
		return
	}
	ctx := r.Context()
	jobs := []map[string]any{}
	config := map[string]any{}
	for _, d := range cronDefs {
		cfg := cronGetConfig(ctx, d.Key, d)
		config[d.Key] = cfg
		cronStateMap.Lock()
		running := cronStateMap.running[d.Key]
		cronStateMap.Unlock()
		nextRun := ""
		if cfg["enabled"].(bool) {
			nextRun = fmt.Sprintf("tiap %d mnt", cfg["intervalMin"].(int))
		}
		jobs = append(jobs, map[string]any{
			"key": d.Key, "name": d.Name, "desc": d.Desc,
			"enabled": cfg["enabled"], "interval": cfg["intervalMin"],
			"lastStatus": cfg["lastStatus"], "lastResult": cfg["lastResult"], "lastRun": cfg["lastRun"],
			"running": running, "nextRun": nextRun,
		})
	}
	cronStateMap.Lock()
	runningMap := map[string]bool{}
	for k, v := range cronStateMap.running {
		runningMap[k] = v
	}
	started := cronStateMap.startedAt
	cronStateMap.Unlock()
	writeJSON(w, 200, map[string]any{
		"success": true, "jobs": jobs, "config": config,
		"state": map[string]any{"startedAt": started, "running": runningMap},
	})
}

func handleWaSettingsData(w http.ResponseWriter, r *http.Request) {
	if requireCap(w, r, "wa.settings") == nil {
		return
	}
	ctx := r.Context()
	cfg := map[string]any{
		"enabled": waEnabled(ctx), "mode": waGatewayMode(),
		"url":         getSetting(ctx, "wa_api_url", "http://127.0.0.1:3000"),
		"token":       getSetting(ctx, "wa_api_token", ""),
		"device":      waDeviceID(ctx),
		"delay":       toInt64(getSetting(ctx, "wa_delay_detik", "15")),
		"jitter":      toInt64(getSetting(ctx, "wa_jitter_detik", "10")),
		"maxrun":      toInt64(getSetting(ctx, "wa_max_per_run", "20")),
		"mulai":       getSetting(ctx, "wa_jam_mulai", "07:00"),
		"selesai":     getSetting(ctx, "wa_jam_selesai", "21:00"),
		"public_base": getSetting(ctx, "wa_public_base", ""),
		"img":         getSetting(ctx, "wa_kwitansi_image", "1") == "1",
	}
	pend, _ := queryOne(ctx, "SELECT COUNT(*) as c FROM wa_queue WHERE status='pending'")
	pending := int64(0)
	if pend != nil {
		pending = toInt64(pend["c"])
	}
	gateway := waGatewayStatus(ctx)
	writeJSON(w, 200, map[string]any{"success": true, "cfg": cfg, "pending": pending, "gatewayStatus": gateway})
}

func handleWaConnectData(w http.ResponseWriter, r *http.Request) {
	if requireCap(w, r, "wa.connect") == nil {
		return
	}
	ctx := r.Context()
	mode := waGatewayMode()
	base := waBase(ctx)
	device := waDeviceID(ctx)
	gateway := waGatewayStatus(ctx)
	initial := map[string]any{"mode": mode, "base": base, "device": device, "gateway": gateway}
	writeJSON(w, 200, map[string]any{"success": true, "mode": mode, "initial": initial})
}

func handleWaTemplatesData(w http.ResponseWriter, r *http.Request) {
	if requireCap(w, r, "wa.templates") == nil {
		return
	}
	ctx := r.Context()
	cfg := map[string]any{}
	for _, k := range []string{"wa_tpl_tagihan", "wa_tpl_kwitansi", "wa_tpl_aktivasi", "wa_tpl_reminder"} {
		v := getSetting(ctx, k, "")
		if v == "" {
			v = waDefaultTpl(k)
		}
		cfg[k] = v
	}
	cfg["wa_salam_list"] = getSetting(ctx, "wa_salam_list", "Halo\nHai\nAssalamualaikum")
	writeJSON(w, 200, map[string]any{"success": true, "cfg": cfg})
}

func handleWaLogsData(w http.ResponseWriter, r *http.Request) {
	if requireCap(w, r, "wa.logs") == nil {
		return
	}
	ctx := r.Context()
	rows, _ := queryAll(ctx, "SELECT * FROM wa_logs ORDER BY id DESC LIMIT 100")
	writeJSON(w, 200, map[string]any{"success": true, "rows": emptySlice(rows)})
}

// handleWaLogResend: kirim ulang pesan dari baris wa_logs yang gagal
// (pesan+target tersimpan; percobaan baru tercatat sebagai baris log baru
// oleh waSend/waSendImage). ponytail: kwitansi dirender ulang dari invoice
// bila nomornya terbaca di pesan agar foto ikut terkirim, selain itu
// teks/caption tersimpan dikirim apa adanya. upgrade: simpan invoice_id di wa_logs.
func handleWaLogResend(w http.ResponseWriter, r *http.Request) {
	me := requireCap(w, r, "wa.resend")
	if me == nil {
		return
	}
	ctx := r.Context()
	id := jInt(readJSON(r), "id")
	row, _ := queryOne(ctx, "SELECT * FROM wa_logs WHERE id=?", id)
	if id <= 0 || row == nil {
		fail(w, 404, "Log pesan tidak ditemukan.")
		return
	}
	if toStr(row["status"]) == "terkirim" {
		fail(w, 400, "Pesan ini sudah terkirim.")
		return
	}
	if !waEnabled(ctx) {
		fail(w, 400, "Gateway WA nonaktif (pengaturan wa_enabled=0).")
		return
	}
	tipe := strDef(toStr(row["tipe"]), "tes")
	phone := toStr(row["target"])
	msg := toStr(row["pesan"])
	if waNormalizePhone(phone) == "" {
		fail(w, 400, "Nomor WA tujuan tidak valid.")
		return
	}
	if tipe == "kwitansi" {
		if nomor := nomorDariPesan(msg); nomor != "" {
			inv, _ := queryOne(ctx, "SELECT i.*,c.nama_pelanggan,c.whatsapp,c.pppoe_username,c.router_id,c.package_id FROM invoices i JOIN customers c ON c.id=i.customer_id WHERE i.nomor_tagihan=?", nomor)
			if inv != nil {
				suffix := sendKwitansiWA(ctx, inv, me, true)
				if strings.Contains(suffix, "terkirim") {
					okJSON(w, fmt.Sprintf("Kwitansi terkirim ulang ke %s.", waNormalizePhone(phone)), nil)
					return
				}
				m := strings.TrimSpace(strings.TrimPrefix(suffix, " WA gagal:"))
				if m == "" {
					m = "gateway nonaktif"
				}
				writeJSON(w, 200, map[string]any{"success": false, "message": "Gagal kirim ulang: " + m})
				return
			}
		}
	}
	if strings.TrimSpace(msg) == "" {
		fail(w, 400, "Isi pesan kosong — tidak dapat dikirim ulang.")
		return
	}
	res := waSend(ctx, toInt64(row["customer_id"]), tipe, phone, msg)
	if res.OK {
		okJSON(w, fmt.Sprintf("Pesan terkirim ulang ke %s.", waNormalizePhone(phone)), nil)
		return
	}
	writeJSON(w, 200, map[string]any{"success": false, "message": "Gagal kirim ulang: " + res.Message})
}

// nomorDariPesan: ambil nomor tagihan (token "INV-...") pertama dari teks pesan.
func nomorDariPesan(msg string) string {
	i := strings.Index(msg, "INV-")
	if i < 0 {
		return ""
	}
	j := i + 4
	for j < len(msg) {
		c := msg[j]
		if (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c == '-' {
			j++
		} else {
			break
		}
	}
	return strings.TrimRight(msg[i:j], "-")
}

func handleSystem(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, 200, map[string]any{"success": true, "message": "GoBill Next.js API aktif"})
}

var _ = json.Marshal // keep imports
var _ = reflect.TypeOf
var _ = filepath.Join
var _ = os.Getenv
