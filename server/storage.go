package main

import (
	"bytes"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"io"
	"io/fs"
	"mime"
	"net/http"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"sort"
	"strings"
	"time"
)

func r2Env(k string) string { return os.Getenv(k) }
func useR2() bool {
	return r2Env("R2_ACCOUNT_ID") != "" && r2Env("R2_ACCESS_KEY_ID") != "" && r2Env("R2_SECRET_ACCESS_KEY") != "" && r2Env("R2_BUCKET") != ""
}
func r2PublicBase() string { return strings.TrimRight(r2Env("R2_PUBLIC_URL"), "/") }
func r2PublicUrl(key string) string {
	pub := r2PublicBase()
	if pub == "" || key == "" {
		return ""
	}
	parts := strings.Split(key, "/")
	for i, p := range parts {
		parts[i] = url.PathEscape(p)
	}
	return pub + "/" + strings.Join(parts, "/")
}
func hmacSHA256(key, data []byte) []byte {
	h := hmac.New(sha256.New, key)
	h.Write(data)
	return h.Sum(nil)
}
func sha256Hex(b []byte) string { h := sha256.Sum256(b); return hex.EncodeToString(h[:]) }

func r2Request(method, key string, body []byte, ct string) (int, []byte, http.Header, error) {
	bucket := r2Env("R2_BUCKET")
	account := r2Env("R2_ACCOUNT_ID")
	host := bucket + "." + account + ".r2.cloudflarestorage.com"
	// virtual-host style: path = /<key>
	now := time.Now().UTC()
	amzDate := now.Format("20060102T150405Z")
	dateStamp := now.Format("20060102")
	payloadHash := sha256Hex(body)
	// canonical URI per segment encode
	parts := strings.Split(key, "/")
	for i, p := range parts {
		parts[i] = url.PathEscape(p)
	}
	canonURI := "/" + strings.Join(parts, "/")
	signedHeaders := "host;x-amz-content-sha256;x-amz-date"
	canonHeaders := "host:" + host + "\n" + "x-amz-content-sha256:" + payloadHash + "\n" + "x-amz-date:" + amzDate + "\n"
	if ct != "" {
		signedHeaders = "content-type;" + signedHeaders
		canonHeaders = "content-type:" + ct + "\n" + canonHeaders
	}
	canonReq := strings.Join([]string{method, canonURI, "", canonHeaders, signedHeaders, payloadHash}, "\n")
	scope := dateStamp + "/auto/s3/aws4_request"
	stringToSign := "AWS4-HMAC-SHA256\n" + amzDate + "\n" + scope + "\n" + sha256Hex([]byte(canonReq))
	kDate := hmacSHA256([]byte("AWS4"+r2Env("R2_SECRET_ACCESS_KEY")), []byte(dateStamp))
	kRegion := hmacSHA256(kDate, []byte("auto"))
	kService := hmacSHA256(kRegion, []byte("s3"))
	kSigning := hmacSHA256(kService, []byte("aws4_request"))
	sig := hex.EncodeToString(hmacSHA256(kSigning, []byte(stringToSign)))
	auth := "AWS4-HMAC-SHA256 Credential=" + r2Env("R2_ACCESS_KEY_ID") + "/" + scope + ", SignedHeaders=" + signedHeaders + ", Signature=" + sig
	u := "https://" + host + canonURI
	var rdr io.Reader
	if body != nil {
		rdr = bytes.NewReader(body)
	}
	req, err := http.NewRequest(method, u, rdr)
	if err != nil {
		return 0, nil, nil, err
	}
	req.Header.Set("x-amz-date", amzDate)
	req.Header.Set("x-amz-content-sha256", payloadHash)
	req.Header.Set("Authorization", auth)
	if ct != "" {
		req.Header.Set("Content-Type", ct)
	}
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		return 0, nil, nil, err
	}
	defer resp.Body.Close()
	b, _ := io.ReadAll(resp.Body)
	return resp.StatusCode, b, resp.Header, nil
}
func putFileR2(key string, body []byte, ct string) (string, error) {
	code, b, _, err := r2Request("PUT", key, body, ct)
	if err != nil {
		return "", err
	}
	if code < 200 || code >= 300 {
		return "", fmt.Errorf("R2 PUT HTTP %d: %s", code, string(b))
	}
	if pub := r2PublicUrl(key); pub != "" {
		return pub, nil
	}
	return "/assets/img/" + path.Base(key), nil
}
func getFileR2(key string) ([]byte, string, bool) {
	code, b, h, err := r2Request("GET", key, nil, "")
	if err != nil || code < 200 || code >= 300 {
		return nil, "", false
	}
	ct := ""
	if h != nil {
		ct = h.Get("Content-Type")
	}
	return b, ct, true
}
func deleteFileR2(key string) {
	if key != "" {
		r2Request("DELETE", key, nil, "")
	}
}

func uploadDir() string { return filepath.Join(cwd(), "data", "uploads") }
func saveLocalUpload(base string, buf []byte) error {
	dir := uploadDir()
	if err := os.MkdirAll(dir, 0755); err != nil {
		return err
	}
	return os.WriteFile(filepath.Join(dir, base), buf, 0644)
}
func deleteLocalUpload(base string) {
	safe := filepath.Base(strings.Split(base, "?")[0])
	if safe == "" || safe == "." {
		return
	}
	for _, d := range []string{uploadDir(), filepath.Join(cwd(), "public", "assets", "img")} {
		os.Remove(filepath.Join(d, safe))
	}
}

// Logo aplikasi: SELALU disk lokal, tidak ke R2 (permintaan user).
func saveLogoLocal(buf []byte, ext string) (string, error) {
	base := "app-logo." + ext
	if err := saveLocalUpload(base, buf); err != nil {
		return "", err
	}
	return "/assets/img/" + base, nil
}
func saveUpload(key string, buf []byte) (string, error) {
	actual := detectImageExt(buf)
	if actual == "" {
		return "", fmt.Errorf("isi file bukan gambar yang valid")
	}
	if normalizeImageExt(path.Ext(key)) != actual {
		return "", fmt.Errorf("ekstensi file tidak sesuai isi")
	}
	ct := imageContentType(actual)
	if ct == "" {
		return "", fmt.Errorf("tipe file tidak diizinkan")
	}
	if useR2() {
		return putFileR2(key, buf, ct)
	}
	base := path.Base(key)
	if err := saveLocalUpload(base, buf); err != nil {
		return "", err
	}
	return "/assets/img/" + base, nil
}
func keyFromRef(ref string) string {
	s := strings.TrimSpace(strings.Split(ref, "?")[0])
	if s == "" {
		return ""
	}
	pub := r2PublicBase()
	if pub != "" && strings.HasPrefix(s, pub+"/") {
		if dec, err := url.PathUnescape(s[len(pub)+1:]); err == nil {
			return dec
		}
		return s[len(pub)+1:]
	}
	if strings.HasPrefix(s, "/assets/img/") {
		return path.Base(s)
	}
	if strings.HasPrefix(s, "http://") || strings.HasPrefix(s, "https://") {
		if u, err := url.Parse(s); err == nil {
			p := strings.TrimPrefix(u.Path, "/")
			if dec, err := url.PathUnescape(p); err == nil {
				return dec
			}
			return p
		}
	}
	return strings.TrimPrefix(s, "/")
}
func deleteUpload(ref string) {
	k := keyFromRef(ref)
	if useR2() && k != "" && !strings.HasPrefix(k, "/assets/") {
		// Ref /assets/img/<base> tidak membawa folder R2; coba semua prefix yang dipakai.
		if strings.Contains(k, "/") {
			deleteFileR2(k)
		} else {
			for _, p := range []string{"rumah/", "app/", "kwitansi/", ""} {
				deleteFileR2(p + k)
			}
		}
	} else {
		deleteLocalUpload(k)
	}
	if useR2() && strings.HasPrefix(ref, "/assets/img/") {
		deleteLocalUpload(path.Base(ref))
	}
}

// assetContentType mengembalikan MIME yang aman berdasarkan ekstensi file.
// Hanya gambar raster yang boleh disajikan inline; tipe lain dipaksa unduhan.
func assetContentType(name string) (string, bool) {
	switch strings.ToLower(path.Ext(name)) {
	case ".png":
		return "image/png", true
	case ".jpg", ".jpeg":
		return "image/jpeg", true
	case ".gif":
		return "image/gif", true
	case ".webp":
		return "image/webp", true
	}
	return "application/octet-stream", false
}

func assetsImgHandler() http.Handler {
	embedded := embeddedWebFS()
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Content-Type-Options", "nosniff")
		name := path.Base(strings.TrimPrefix(r.URL.Path, "/assets/img/"))
		if name == "" || name == "." || name == "/" || strings.Contains(name, "..") {
			http.NotFound(w, r)
			return
		}
		mimeType, inline := assetContentType(name)
		if !inline {
			if cd := mime.FormatMediaType("attachment", map[string]string{"filename": name}); cd != "" {
				w.Header().Set("Content-Disposition", cd)
			}
		}
		// Logo aplikasi selalu lokal (permintaan user) -> lewati R2.
		isLogo := strings.HasPrefix(name, "app-logo.")
		// R2 dulu (app/, rumah/, lalu root) utk file non-logo — samakan route lama TS.
		if useR2() && !isLogo {
			for _, prefix := range []string{"app/", "rumah/", ""} {
				key := prefix + name
				if b, _, ok := getFileR2(key); ok {
					if pub := r2PublicUrl(key); pub != "" {
						http.Redirect(w, r, pub, http.StatusFound)
						return
					}
					w.Header().Set("Content-Type", mimeType)
					w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
					_, _ = w.Write(b)
					return
				}
			}
		}
		for _, d := range []string{uploadDir(), filepath.Join(cwd(), "public", "assets", "img")} {
			full := filepath.Join(d, name)
			if fi, err := os.Stat(full); err == nil && !fi.IsDir() {
				w.Header().Set("Content-Type", mimeType)
				w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
				http.ServeFile(w, r, full)
				return
			}
		}
		// Logo/aset bawaan hasil build Vite tersedia di dalam binary.
		if embedded != nil {
			if b, err := fs.ReadFile(embedded, path.Join("assets", "img", name)); err == nil {
				w.Header().Set("Content-Type", mimeType)
				w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
				_, _ = w.Write(b)
				return
			}
		}
		http.NotFound(w, r)
	})
}

var _ = sort.Strings
