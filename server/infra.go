package main

import (
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"strings"
)

// R2 config disimpan di .env (bukan per-tenant): kunci global infrastruktur SaaS.
var r2Keys = []string{"R2_ACCOUNT_ID", "R2_BUCKET", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_PUBLIC_URL"}

func r2Config() map[string]any {
	out := map[string]any{}
	for _, k := range r2Keys {
		v := os.Getenv(k)
		if k == "R2_ACCESS_KEY_ID" || k == "R2_SECRET_ACCESS_KEY" {
			out[k] = v != "" // secrets: jangan pernah kirim nilai ke frontend
		} else {
			out[k] = v
		}
	}
	out["aktif"] = useR2()
	return out
}

func handleR2Data(w http.ResponseWriter, r *http.Request) {
	if !controlAuthorized(r) {
		fail(w, 403, "Akses kontrol ditolak (token tidak valid).")
		return
	}
	writeJSON(w, 200, map[string]any{"success": true, "config": r2Config()})
}

func handleR2Post(w http.ResponseWriter, r *http.Request) {
	if !controlAuthorized(r) {
		fail(w, 403, "Akses kontrol ditolak (token tidak valid).")
		return
	}
	m := readJSON(r)
	updates := map[string]string{}
	for _, k := range r2Keys {
		v := strings.TrimSpace(jStr(m, k))
		if v == "" {
			continue // kosong = biarkan nilai lama (terutama secret)
		}
		updates[k] = v
	}
	if err := saveEnvKeys(filepath.Join(cwd(), ".env"), updates); err != nil {
		fail(w, 500, "Gagal menyimpan konfigurasi R2: "+err.Error())
		return
	}
	for k, v := range updates {
		os.Setenv(k, v) // langsung aktif tanpa restart
	}
	writeJSON(w, 200, map[string]any{"success": true, "message": "Konfigurasi R2 disimpan.", "config": r2Config()})
}

// saveEnvKeys: update/ tambah kunci di file .env tanpa menghapus baris lain.
func saveEnvKeys(path string, updates map[string]string) error {
	if len(updates) == 0 {
		return nil
	}
	raw, err := os.ReadFile(path)
	if err != nil && !os.IsNotExist(err) {
		return err
	}
	lines := []string{}
	if len(raw) > 0 {
		lines = strings.Split(strings.TrimRight(string(raw), "\n"), "\n")
	}
	seen := map[string]bool{}
	for i, line := range lines {
		trimmed := strings.TrimSpace(line)
		if trimmed == "" || strings.HasPrefix(trimmed, "#") {
			continue
		}
		parts := strings.SplitN(line, "=", 2)
		if len(parts) != 2 {
			continue
		}
		key := strings.TrimSpace(parts[0])
		if v, ok := updates[key]; ok {
			lines[i] = key + "=" + v
			seen[key] = true
		}
	}
	keys := make([]string, 0, len(updates))
	for k := range updates {
		keys = append(keys, k)
	}
	// urutan deterministik
	for i := 0; i < len(keys); i++ {
		for j := i + 1; j < len(keys); j++ {
			if keys[j] < keys[i] {
				keys[i], keys[j] = keys[j], keys[i]
			}
		}
	}
	for _, k := range keys {
		if !seen[k] {
			lines = append(lines, k+"="+updates[k])
		}
	}
	if err := os.WriteFile(path, []byte(strings.Join(lines, "\n")+"\n"), 0o600); err != nil {
		return fmt.Errorf("tulis .env: %w", err)
	}
	return nil
}
