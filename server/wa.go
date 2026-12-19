package main

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"mime/multipart"
	"net"
	"net/http"
	"net/textproto"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

// ---------- WA / GOWA (port services.ts) ----------

func waBase(ctx context.Context) string {
	return strings.TrimRight(getSetting(ctx, "wa_api_url", "http://127.0.0.1:3000"), "/")
}
func waToken(ctx context.Context) string { return getSetting(ctx, "wa_api_token", "") }
func waDeviceID(ctx context.Context) string {
	return strings.TrimSpace(getSetting(ctx, "wa_device_id", ""))
}
func waGatewayMode() string { return "gowa" }

func waHeaders(ctx context.Context) map[string]string {
	h := map[string]string{"Content-Type": "application/json"}
	if t := waToken(ctx); t != "" {
		h["Authorization"] = "Basic " + base64.StdEncoding.EncodeToString([]byte(t))
	}
	if d := waDeviceID(ctx); d != "" {
		h["X-Device-Id"] = d
	}
	return h
}

type waResult struct {
	OK      bool           `json:"ok"`
	Message string         `json:"message"`
	Raw     map[string]any `json:"-"`
}

func waDo(ctx context.Context, method, path string, body []byte) (int, map[string]any, []byte, error) {
	req, err := http.NewRequestWithContext(ctx, method, waBase(ctx)+path, bytes.NewReader(body))
	if err != nil {
		return 0, nil, nil, err
	}
	for k, v := range waHeaders(ctx) {
		req.Header.Set(k, v)
	}
	client := &http.Client{Timeout: 30 * time.Second}
	resp, err := client.Do(req)
	if err != nil {
		return 0, nil, nil, err
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(resp.Body)
	out := map[string]any{}
	_ = json.Unmarshal(raw, &out)
	return resp.StatusCode, out, raw, nil
}

func logWa(ctx context.Context, customerID int64, tipe, target, msg, status, respon string) {
	var cid any
	if customerID != 0 {
		cid = customerID
	}
	_, _ = queryExec(ctx, "INSERT INTO wa_logs (customer_id,tipe,target,pesan,status,respon) VALUES (?,?,?,?,?,?)", cid, tipe, target, msg, status, respon)
}

func waCodeOK(code int, out map[string]any) bool {
	c := strings.ToUpper(fmt.Sprint(out["code"]))
	_ = c
	raw := fmt.Sprint(out["code"])
	return (code >= 200 && code < 300) && (raw == "200" || strings.EqualFold(raw, "SUCCESS") || strings.EqualFold(raw, "OK") || strings.EqualFold(raw, "success"))
}

func waSend(ctx context.Context, customerID int64, tipe, phone, message string) waResult {
	target := waNormalizePhone(phone)
	if target == "" {
		logWa(ctx, customerID, tipe, phone, message, "gagal", "nomor tidak valid")
		return waResult{OK: false, Message: "Nomor WA tidak valid."}
	}
	payload, _ := json.Marshal(map[string]any{"phone": target, "message": message})
	code, out, raw, err := waDo(ctx, "POST", "/send/message", payload)
	if err != nil {
		logWa(ctx, customerID, tipe, target, message, "gagal", err.Error())
		return waResult{OK: false, Message: err.Error()}
	}
	ok := waCodeOK(code, out)
	msg := toStr(out["message"])
	if msg == "" {
		msg = string(raw)
	}
	status := "gagal"
	if ok {
		status = "terkirim"
	}
	logWa(ctx, customerID, tipe, target, message, status, string(raw))
	return waResult{OK: ok, Message: msg, Raw: out}
}

func waSendImage(ctx context.Context, customerID int64, tipe, phone, caption, imagePath, imageURL string) waResult {
	target := waNormalizePhone(phone)
	if target == "" {
		return waResult{OK: false, Message: "Nomor WA tidak valid."}
	}
	var buf bytes.Buffer
	mw := multipart.NewWriter(&buf)
	_ = mw.WriteField("phone", target)
	_ = mw.WriteField("caption", caption)
	// GOWA /send/image membaca file multipart "image" atau field "image_url",
	// caption di field "caption". ponytail: upload file lokal langsung agar
	// tidak bergantung wa_public_base; image_url hanya untuk hasil R2.
	sent := false
	if imagePath != "" {
		if b, rerr := os.ReadFile(imagePath); rerr == nil {
			hdr := make(textproto.MIMEHeader)
			hdr.Set("Content-Disposition", fmt.Sprintf(`form-data; name="image"; filename="%s"`, filepath.Base(imagePath)))
			hdr.Set("Content-Type", "image/png")
			if pw, perr := mw.CreatePart(hdr); perr == nil {
				_, _ = pw.Write(b)
				sent = true
			}
		}
	}
	if !sent && imageURL != "" {
		_ = mw.WriteField("image_url", imageURL)
		sent = true
	}
	if !sent {
		logWa(ctx, customerID, tipe, target, caption, "gagal", "file gambar kwitansi tidak tersedia")
		return waResult{OK: false, Message: "File gambar kwitansi tidak tersedia."}
	}
	_ = mw.Close()
	req, err := http.NewRequestWithContext(ctx, "POST", waBase(ctx)+"/send/image", &buf)
	if err != nil {
		return waResult{OK: false, Message: err.Error()}
	}
	for k, v := range waHeaders(ctx) {
		req.Header.Set(k, v)
	}
	req.Header.Set("Content-Type", mw.FormDataContentType())
	client := &http.Client{Timeout: 30 * time.Second}
	resp, err := client.Do(req)
	if err != nil {
		logWa(ctx, customerID, tipe, target, caption, "gagal", err.Error())
		return waResult{OK: false, Message: err.Error()}
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(resp.Body)
	out := map[string]any{}
	_ = json.Unmarshal(raw, &out)
	ok := waCodeOK(resp.StatusCode, out)
	status := "gagal"
	if ok {
		status = "terkirim"
	}
	logWa(ctx, customerID, tipe, target, caption, status, string(raw))
	return waResult{OK: ok, Message: toStr(out["message"]), Raw: out}
}

func waGowaStatus(ctx context.Context) map[string]any {
	res := map[string]any{"ok": false, "message": "Belum terhubung", "connected": false}
	path := "/app/status"
	if d := waDeviceID(ctx); d != "" {
		path = "/devices/" + d + "/status"
	}
	code, out, _, err := waDo(ctx, "GET", path, nil)
	if err != nil || code < 200 || code >= 300 {
		if err != nil {
			res["message"] = err.Error()
		} else {
			res["message"] = fmt.Sprintf("GOWA HTTP %d", code)
		}
		return res
	}
	data := gowaData(out)
	connected := isTrue(data["is_connected"]) && isTrue(data["is_logged_in"])
	res["ok"] = connected
	res["connected"] = connected
	res["data"] = data
	if connected {
		res["message"] = "Terhubung"
	} else {
		res["message"] = "Belum terhubung"
	}
	return res
}

func waGatewayStatus(ctx context.Context) map[string]any { return waGowaStatus(ctx) }

// gowaData: respons GOWA v3.7 memakai envelope "results", versi lama "data".
func gowaData(out map[string]any) map[string]any {
	for _, k := range []string{"results", "data"} {
		if m, ok := out[k].(map[string]any); ok && m != nil {
			return m
		}
	}
	return out
}

func firstStr(m map[string]any, keys ...string) string {
	for _, k := range keys {
		if s := toStr(m[k]); s != "" {
			return s
		}
	}
	return ""
}

func waGowaQrLogin(ctx context.Context) map[string]any {
	res := map[string]any{"ok": false, "message": ""}
	// GOWA v3.7: /devices/<id>/qr tidak ada; login lewat GET /devices/<id>/login.
	// Bila device sudah login, endpoint itu membalas ALREADY_LOGGED_IN (400).
	path := "/app/qr"
	if d := waDeviceID(ctx); d != "" {
		path = "/devices/" + d + "/login"
	}
	code, out, _, err := waDo(ctx, "GET", path, nil)
	if err != nil {
		res["message"] = err.Error()
		return res
	}
	if code < 200 || code >= 300 {
		if strings.Contains(fmt.Sprint(out["code"]), "ALREADY_LOGGED_IN") {
			st := waGowaStatus(ctx)
			res["ok"] = true
			res["already_logged_in"] = isTrue(st["connected"])
			res["data"] = st["data"]
			if isTrue(st["connected"]) {
				return res
			}
		}
		res["message"] = fmt.Sprintf("GOWA HTTP %d", code)
		return res
	}
	data := gowaData(out)
	res["ok"] = true
	res["data"] = data
	res["qr_link"] = firstStr(data, "qr_link", "qrLink", "qrcode", "qrString")
	res["qr_duration"] = data["qr_duration"]
	res["already_logged_in"] = isTrue(data["is_logged_in"])
	return res
}

func waFetchQRImage(ctx context.Context, link string) ([]byte, string, int, error) {
	req, err := http.NewRequestWithContext(ctx, "GET", link, nil)
	if err != nil {
		return nil, "", 0, err
	}
	for k, v := range waHeaders(ctx) {
		req.Header.Set(k, v)
	}
	client := &http.Client{Timeout: 30 * time.Second}
	resp, err := client.Do(req)
	if err != nil {
		return nil, "", 0, err
	}
	defer resp.Body.Close()
	b, _ := io.ReadAll(resp.Body)
	return b, resp.Header.Get("Content-Type"), resp.StatusCode, nil
}

func waEnabled(ctx context.Context) bool {
	return getSetting(ctx, "wa_enabled", "0") == "1"
}

func waInWindow(ctx context.Context) bool {
	now := time.Now()
	cur := now.Format("15:04")
	mulai := getSetting(ctx, "wa_jam_mulai", "07:00")
	selesai := getSetting(ctx, "wa_jam_selesai", "21:00")
	return cur >= mulai && cur < selesai
}

type queueResult struct {
	OK        bool   `json:"success"`
	Message   string `json:"message"`
	Sent      int    `json:"sent,omitempty"`
	Failed    int    `json:"failed,omitempty"`
	Processed int    `json:"processed,omitempty"`
	Skipped   bool   `json:"skipped,omitempty"`
}

var waQueueRunMu sync.Mutex

const waQueueClaimLeaseMinutes = 10

// claimWaQueueRow mengklaim satu baris secara atomik sebelum dikirim agar dua
// proses (manual/cron atau instance berbeda) tidak mengirim pesan yang sama.
// Baris berstatus 'sending' yang melewati masa lease (mis. proses mati) boleh
// diambil ulang.
func claimWaQueueRow(ctx context.Context, id int64) (bool, error) {
	changes, err := txExecResult(ctx, [][]any{{
		"UPDATE wa_queue SET status='sending', scheduled_at=datetime('now','localtime','+" + fmt.Sprint(waQueueClaimLeaseMinutes) + " minutes') WHERE id=? AND ((status='pending' AND (scheduled_at IS NULL OR scheduled_at <= datetime('now','localtime'))) OR (status='sending' AND scheduled_at IS NOT NULL AND scheduled_at <= datetime('now','localtime')))",
		id,
	}})
	if err != nil {
		return false, err
	}
	return len(changes) > 0 && changes[0] == 1, nil
}

func processWaQueue(ctx context.Context, force bool) (queueResult, error) {
	r := queueResult{}
	if !waQueueRunMu.TryLock() {
		r.Message = "Proses antrean WA sedang berjalan."
		r.Skipped = true
		return r, nil
	}
	defer waQueueRunMu.Unlock()
	if !waEnabled(ctx) {
		r.Message = "WA gateway nonaktif."
		r.Skipped = true
		return r, nil
	}
	if !force && !waInWindow(ctx) {
		r.Message = fmt.Sprintf("Di luar jam kirim (%s-%s).", getSetting(ctx, "wa_jam_mulai", "07:00"), getSetting(ctx, "wa_jam_selesai", "21:00"))
		r.Skipped = true
		return r, nil
	}
	maxRun := int(toInt64(getSetting(ctx, "wa_max_per_run", "20")))
	if maxRun < 1 {
		maxRun = 20
	}
	delay := int(toInt64(getSetting(ctx, "wa_delay_detik", "15")))
	jitter := int(toInt64(getSetting(ctx, "wa_jitter_detik", "10")))
	rows, err := queryAll(ctx, "SELECT * FROM wa_queue WHERE ((status='pending' AND (scheduled_at IS NULL OR scheduled_at <= datetime('now','localtime'))) OR (status='sending' AND scheduled_at IS NOT NULL AND scheduled_at <= datetime('now','localtime'))) ORDER BY id ASC LIMIT ?", maxRun)
	if err != nil {
		return r, err
	}
	processed := 0
	for i, row := range rows {
		if i > 0 {
			wait := delay
			if jitter > 0 {
				wait += randIntn(jitter)
			}
			if wait > 0 {
				timer := time.NewTimer(time.Duration(wait) * time.Second)
				select {
				case <-ctx.Done():
					timer.Stop()
					return r, ctx.Err()
				case <-timer.C:
				}
			}
		}
		id := toInt64(row["id"])
		claimed, cerr := claimWaQueueRow(ctx, id)
		if cerr != nil {
			log.Printf("[wa] gagal klaim antrean %d: %v", id, cerr)
			continue
		}
		if !claimed {
			continue
		}
		processed++
		phone := toStr(row["target"])
		msg := toStr(row["pesan"])
		tipe := toStr(row["tipe"])
		cid := toInt64(row["customer_id"])
		res := waSend(ctx, cid, tipe, phone, msg)
		att := toInt64(row["attempts"]) + 1
		if res.OK {
			r.Sent++
			if _, err := queryExec(ctx, "UPDATE wa_queue SET status='sent',attempts=?,respon=?,sent_at=datetime('now','localtime') WHERE id=? AND status='sending'", att, res.Message, id); err != nil {
				log.Printf("[wa] gagal tandai terkirim (antrean %d): %v", id, err)
			}
		} else if att < 3 {
			if _, err := queryExec(ctx, "UPDATE wa_queue SET status='pending',attempts=?,respon=?,scheduled_at=datetime('now','localtime','+15 minutes') WHERE id=? AND status='sending'", att, res.Message, id); err != nil {
				log.Printf("[wa] gagal jadwal ulang antrean %d: %v", id, err)
			}
		} else {
			r.Failed++
			if _, err := queryExec(ctx, "UPDATE wa_queue SET status='failed',attempts=?,respon=? WHERE id=? AND status='sending'", att, res.Message, id); err != nil {
				log.Printf("[wa] gagal tandai gagal permanen (antrean %d): %v", id, err)
			}
		}
	}
	r.Processed = processed
	r.OK = true
	r.Message = fmt.Sprintf("WA: %d terkirim, %d gagal permanen.", r.Sent, r.Failed)
	return r, nil
}

func queueReminder(ctx context.Context, hari int, periode string) (map[string]any, error) {
	rows, err := queryAll(ctx, `SELECT i.id,i.nomor_tagihan,i.total_tagihan,i.batas_bayar,i.periode_bulan,c.id AS cid,c.nama_pelanggan AS cname,c.whatsapp FROM invoices i JOIN customers c ON c.id=i.customer_id WHERE i.status NOT IN ('paid','lunas') AND date(i.batas_bayar)=date('now','localtime','+' || ? || ' day') ORDER BY c.nama_pelanggan`, hari)
	if err != nil {
		return nil, err
	}
	queued, dup, nowa := 0, 0, 0
	for _, row := range rows {
		if periode != "" && toStr(row["periode_bulan"]) != periode {
			continue
		}
		phone := waNormalizePhone(toStr(row["whatsapp"]))
		if phone == "" {
			nowa++
			continue
		}
		dupRow, _ := queryOne(ctx, "SELECT id FROM wa_queue WHERE status='pending' AND customer_id=? AND pesan ILIKE '%'||?||'%'", toInt64(row["cid"]), toStr(row["nomor_tagihan"]))
		if dupRow != nil {
			dup++
			continue
		}
		var days string
		if hari == 0 {
			days = "hari ini"
		} else if hari == 1 {
			days = "besok"
		} else {
			days = fmt.Sprintf("H-%d", hari)
		}
		_ = days
		tpl := getSetting(ctx, "wa_tpl_reminder", "")
		if tpl == "" {
			tpl = waDefaultTpl("wa_tpl_reminder")
		}
		msg := waRender(ctx, tpl, map[string]any{
			"nama": toStr(row["cname"]), "periode": toStr(row["periode_bulan"]),
			"nominal": rupiah(row["total_tagihan"]), "nomor": toStr(row["nomor_tagihan"]),
			"jatuh_tempo": toStr(row["batas_bayar"]),
		})
		_, _ = queryExec(ctx, "INSERT INTO wa_queue (customer_id,tipe,target,pesan,status) VALUES (?,?,?,?, 'pending')", toInt64(row["cid"]), "reminder", phone, msg)
		queued++
	}
	label := "hari ini"
	if hari == 1 {
		label = "besok"
	} else if hari > 1 {
		label = fmt.Sprintf("H-%d", hari)
	}
	out := map[string]any{
		"message": fmt.Sprintf("Reminder %s: %d antrean baru, %d duplikat, %d tanpa WA.", label, queued, dup, nowa),
		"queued":  queued, "skipDup": dup, "skipNoWa": nowa,
	}
	return out, nil
}

func runReminderJob(ctx context.Context, hari int) (map[string]any, error) {
	out, err := queueReminder(ctx, hari, "")
	if err != nil {
		return nil, err
	}
	if !waEnabled(ctx) {
		out["message"] = toStr(out["message"]) + " Catatan: gateway WhatsApp NONAKTIF, pesan baru terkirim setelah WA diaktifkan kembali."
	}
	return out, nil
}

// ---------- RouterOS services ----------

func syncCustomerConnections(ctx context.Context) (map[string]any, error) {
	routers, err := queryAll(ctx, "SELECT * FROM routers ORDER BY lokasi_site ASC")
	if err != nil {
		return nil, err
	}
	updated := 0
	for _, raw := range routers {
		r := decryptRouter(raw)
		api := routerROS(r, 5*time.Second)
		if !api.connect() {
			_, _ = queryExec(ctx, "UPDATE routers SET status='offline',last_check=datetime('now','localtime') WHERE id=?", toInt64(r["id"]))
			continue
		}
		active, err := api.comm("/ppp/active/print", nil, nil)
		api.disconnect()
		if err != nil {
			continue
		}
		seen := map[string]bool{}
		for _, s := range active {
			name := toStr(s["name"])
			if name == "" {
				continue
			}
			seen[name] = true
			_, _ = queryExec(ctx, "UPDATE customers SET status_koneksi='online',ip=?,last_seen=datetime('now','localtime') WHERE pppoe_username=? AND router_id=?", toStr(s["address"]), name, toInt64(r["id"]))
			updated++
		}
		// Router ini berhasil dibaca penuh → yang sebelumnya online di router ini
		// tetapi tidak muncul di hasil scan berarti memang sudah putus: tandai offline.
		// (Hanya untuk router yang scan-nya sukses — tidak menyentuh router offline.)
		live, _ := queryAll(ctx, "SELECT pppoe_username FROM customers WHERE router_id=? AND status_koneksi='online'", toInt64(r["id"]))
		for _, c := range live {
			un := toStr(c["pppoe_username"])
			if un != "" && !seen[un] {
				_, _ = queryExec(ctx, "UPDATE customers SET status_koneksi='offline' WHERE pppoe_username=? AND router_id=?", un, toInt64(r["id"]))
				updated++
			}
		}
		_, _ = queryExec(ctx, "UPDATE routers SET status='online',last_check=datetime('now','localtime') WHERE id=?", toInt64(r["id"]))
	}
	return map[string]any{"message": fmt.Sprintf("Sinkronisasi selesai: %d sesi aktif diperbarui.", updated), "updated": updated}, nil
}

type rosPppAPI interface {
	comm(cmd string, params map[string]string, keys []string) ([]map[string]any, error)
	talk(words []string) ([]map[string]any, error)
}

// disablePppSecretForIsolir hanya dianggap berhasil bila secret ditemukan dan
// perintah disable di MikroTik sukses (tanpa error transport maupun !trap).
func disablePppSecretForIsolir(api rosPppAPI, pppoe string) error {
	pppoe = strings.TrimSpace(pppoe)
	if pppoe == "" {
		return fmt.Errorf("username PPPoE kosong")
	}
	sec, err := api.comm("/ppp/secret/print", map[string]string{"?name": pppoe}, []string{"?name"})
	if err != nil {
		return fmt.Errorf("cek secret: %w", err)
	}
	if e := rosTrap(sec); e != "" {
		return fmt.Errorf("cek secret: %s", e)
	}
	sid := ""
	for _, s := range sec {
		if toStr(s["name"]) == pppoe {
			sid = toStr(s[".id"])
			break
		}
	}
	if sid == "" {
		return fmt.Errorf("secret PPPoE tidak ditemukan")
	}
	res, err := api.talk([]string{"/ppp/secret/set", "=.id=" + sid, "=disabled=yes"})
	if err != nil {
		return fmt.Errorf("disable secret: %w", err)
	}
	if e := rosTrap(res); e != "" {
		return fmt.Errorf("disable secret: %s", e)
	}
	return nil
}

func kickPppActive(api rosPppAPI, pppoe string) error {
	act, err := api.comm("/ppp/active/print", map[string]string{"?name": pppoe}, []string{"?name"})
	if err != nil {
		return fmt.Errorf("cek sesi aktif: %w", err)
	}
	if e := rosTrap(act); e != "" {
		return fmt.Errorf("cek sesi aktif: %s", e)
	}
	for _, s := range act {
		if toStr(s["name"]) != pppoe {
			continue
		}
		sid := toStr(s[".id"])
		if sid == "" {
			continue
		}
		res, err := api.talk([]string{"/ppp/active/remove", "=.id=" + sid})
		if err != nil {
			return fmt.Errorf("putus sesi aktif: %w", err)
		}
		if e := rosTrap(res); e != "" {
			return fmt.Errorf("putus sesi aktif: %s", e)
		}
	}
	return nil
}

func autoIsolirInternal(ctx context.Context) (map[string]any, error) {
	rows, err := queryAll(ctx, `SELECT c.id,c.pppoe_username,c.router_id,c.nama_pelanggan FROM customers c WHERE c.status='aktif' AND EXISTS (SELECT 1 FROM invoices i WHERE i.customer_id=c.id AND i.status NOT IN ('paid','lunas') AND date(i.batas_bayar) < date('now','localtime'))`)
	if err != nil {
		return nil, err
	}
	count, failed := 0, 0
	byRouter := map[int64][]map[string]any{}
	for _, r := range rows {
		byRouter[toInt64(r["router_id"])] = append(byRouter[toInt64(r["router_id"])], r)
	}
	for rid, cs := range byRouter {
		if rid == 0 {
			failed += len(cs)
			continue
		}
		raw, rerr := queryOne(ctx, "SELECT * FROM routers WHERE id=?", rid)
		if rerr != nil {
			log.Printf("[auto-isolir] gagal memuat router %d: %v", rid, rerr)
			failed += len(cs)
			continue
		}
		if raw == nil {
			failed += len(cs)
			continue
		}
		api := routerROS(decryptRouter(raw), 5*time.Second)
		if !api.connect() {
			log.Printf("[auto-isolir] gagal konek ke router %d (%s)", rid, toStr(raw["ip_address"]))
			failed += len(cs)
			continue
		}
		for _, c := range cs {
			cid := toInt64(c["id"])
			pppoe := strings.TrimSpace(toStr(c["pppoe_username"]))
			if err := disablePppSecretForIsolir(api, pppoe); err != nil {
				log.Printf("[auto-isolir] pelanggan %d (%s) gagal diisolir: %v", cid, pppoe, err)
				failed++
				continue
			}
			if err := kickPppActive(api, pppoe); err != nil {
				log.Printf("[auto-isolir] pelanggan %d (%s) gagal memutus sesi aktif: %v", cid, pppoe, err)
			}
			if _, err := queryExec(ctx, "UPDATE customers SET status='isolir' WHERE id=?", cid); err != nil {
				log.Printf("[auto-isolir] gagal update status pelanggan %d: %v", cid, err)
				failed++
				continue
			}
			count++
		}
		api.disconnect()
	}
	msg := fmt.Sprintf("Auto-isolir: %d pelanggan diisolir.", count)
	if failed > 0 {
		msg += fmt.Sprintf(" %d pelanggan gagal/lewati.", failed)
	}
	return map[string]any{"message": msg, "count": count, "failed": failed}, nil
}

// ---------- Remote NAT ----------

type remoteLock struct {
	User      string    `json:"user"`
	Pppoe     string    `json:"pppoe"`
	TargetIP  string    `json:"-"`
	ProxyHost string    `json:"-"`
	ProxyPort int       `json:"-"`
	Since     time.Time `json:"since"`
}

var remoteLocks = struct {
	sync.Mutex
	m map[int64]remoteLock
}{m: map[int64]remoteLock{}}

func lockAlive(l remoteLock) bool { return time.Since(l.Since) < 5*time.Minute }

// ponytail: rule NAT remote statis satu per router (comment persis "BILLING-REMOTE").
// Remote pertama membuat rule; remote berikutnya cukup mengubah to-addresses ke IP
// pelanggan yang diremote. Tidak ada lagi hapus rule (cron remote_cleanup dihapus).
func ensureRemoteNatRule(api *ROSClient, toPort int64, targetIP string) error {
	rules, err := api.comm("/ip/firewall/nat/print", nil, nil)
	if err != nil {
		return fmt.Errorf("Gagal baca rule NAT router: %w", err)
	}
	if m := rosTrap(rules); m != "" {
		return fmt.Errorf("Gagal baca rule NAT router: %s", m)
	}
	// Kumpulkan semua rule statis; duplikat lama (kalau print sempat gagal) dibersihkan
	// supaya tidak ada rule basi yang menyalip dengan to-addresses pelanggan sebelumnya.
	var ids []string
	for _, r := range rules {
		c := toStr(r["comment"])
		switch {
		case c == "BILLING-REMOTE":
			ids = append(ids, toStr(r[".id"]))
		case strings.HasPrefix(c, "BILLING-REMOTE-"): // rule dinamis lama per pelanggan
			api.talk([]string{"/ip/firewall/nat/remove", "=.id=" + toStr(r[".id"])})
		}
	}
	staticID := ""
	if len(ids) > 0 {
		staticID = ids[0]
		for _, extra := range ids[1:] {
			api.talk([]string{"/ip/firewall/nat/remove", "=.id=" + extra})
		}
	}
	dport := strconv.FormatInt(toPort, 10)
	if staticID != "" {
		res, err := api.talk([]string{"/ip/firewall/nat/set", "=.id=" + staticID,
			"=action=dst-nat", "=protocol=tcp", "=dst-port=" + dport,
			"=to-addresses=" + targetIP, "=to-ports=80", "=disabled=no"})
		if err != nil {
			return err
		}
		if m := rosTrap(res); m != "" {
			return fmt.Errorf("Gagal ubah rule remote: %s", m)
		}
		return nil
	}
	res, err := api.comm("/ip/firewall/nat/add", map[string]string{
		"chain": "dstnat", "action": "dst-nat", "protocol": "tcp", "dst-port": dport,
		"to-addresses": targetIP, "to-ports": "80", "comment": "BILLING-REMOTE",
	}, []string{"chain", "action", "protocol", "dst-port", "to-addresses", "to-ports", "comment"})
	if err != nil {
		return err
	}
	if m := rosTrap(res); m != "" {
		return fmt.Errorf("Gagal buat rule remote: %s", m)
	}
	return nil
}

func remoteNatForward(ctx context.Context, router map[string]any, pppoe, targetIP, user string) (map[string]any, error) {
	rid := toInt64(router["id"])
	remoteLocks.Lock()
	if l, ok := remoteLocks.m[rid]; ok && lockAlive(l) {
		remoteLocks.Unlock()
		since := l.Since.Format("15:04")
		site := toStr(router["lokasi_site"])
		if site == "" {
			site = toStr(router["ip_address"])
		}
		return map[string]any{
			"success": false, "locked": true,
			"message": fmt.Sprintf("Router \"%s\" sedang diremote oleh %s untuk pelanggan %s sejak %s. Silakan tunggu sampai selesai.", site, l.User, l.Pppoe, since),
			"lock":    map[string]any{"user": l.User, "pppoe": l.Pppoe, "since": l.Since.Format("2006-01-02 15:04:05")},
		}, nil
	}
	remoteLocks.Unlock()
	api := routerROS(decryptRouter(router), 5*time.Second)
	if !api.connect() {
		return nil, fmt.Errorf("Gagal konek ke MikroTik %s", toStr(router["ip_address"]))
	}
	defer api.disconnect()
	toPort := toInt64(router["remote_port"])
	if toPort == 0 {
		toPort = 22
	}
	if err := ensureRemoteNatRule(api, toPort, targetIP); err != nil {
		return nil, err
	}
	// ponytail: GoBill tidak selalu bisa menjangkau IP pelanggan langsung (router tunnel).
	// Probe cepat: tidak terjangkau -> proxy lewat NAT router (ip_address:remote_port).
	proxyHost, proxyPort := "", 0
	if conn, err := net.DialTimeout("tcp", net.JoinHostPort(targetIP, "80"), 1500*time.Millisecond); err != nil {
		proxyHost = toStr(router["ip_address"])
		proxyPort = int(toPort)
	} else {
		conn.Close()
	}
	remoteLocks.Lock()
	remoteLocks.m[rid] = remoteLock{User: user, Pppoe: pppoe, TargetIP: targetIP, ProxyHost: proxyHost, ProxyPort: proxyPort, Since: time.Now()}
	remoteLocks.Unlock()
	url := fmt.Sprintf("/api/remote_proxy/%d/", rid)
	if proxyHost != "" {
		sch := "http"
		if proxyPort == 443 {
			sch = "https"
		}
		url = fmt.Sprintf("%s://%s", sch, net.JoinHostPort(proxyHost, strconv.Itoa(proxyPort)))
	}
	return map[string]any{
		"success": true,
		"message": fmt.Sprintf("Remote aktif: modem %s dibuka lewat GoBill (%s).", targetIP, url),
		"port":    toPort, "url": url, "ip": targetIP, "toPort": "80", "router_id": rid,
	}, nil
}

// ---------- Cron ----------

type cronDef struct {
	Key, Name, Desc string
	DefEnabled      bool
	DefInterval     int
}

var cronDefs = []cronDef{
	{"wa_queue", "Proses Antrean WA", "Kirim antrean WA yang tertunda sesuai jadwal.", false, 5},
	{"reminder_h1", "Reminder H-1", "Antrekan reminder jatuh tempo besok.", false, 1440},
	{"reminder_h0", "Reminder H-0", "Antrekan reminder jatuh tempo hari ini.", false, 1440},
	{"sync_koneksi", "Sinkron Koneksi", "Sinkronkan status koneksi PPPoE dari MikroTik.", true, 5},
	{"auto_isolir", "Auto Isolir", "Isolir pelanggan menunggak melewati jatuh tempo.", false, 1440},
}

var cronStateMap = struct {
	sync.Mutex
	running   map[string]bool
	startedAt string
}{running: map[string]bool{}}

func cronGetConfig(ctx context.Context, key string, def cronDef) map[string]any {
	en := def.DefEnabled
	if v := getSetting(ctx, "cron_"+key+"_enabled", ""); v != "" {
		en = v == "1"
	}
	iv := def.DefInterval
	if v := getSetting(ctx, "cron_"+key+"_interval_min", ""); v != "" {
		if n := int(toInt64(v)); n >= 1 {
			iv = n
		}
	}
	return map[string]any{
		"enabled": en, "intervalMin": iv,
		"lastRun":    getSetting(ctx, "cron_"+key+"_last_run", ""),
		"lastResult": truncateStr(getSetting(ctx, "cron_"+key+"_last_result", ""), 500),
		"lastStatus": getSetting(ctx, "cron_"+key+"_last_status", ""),
	}
}

func truncateStr(s string, n int) string {
	if len(s) > n {
		return s[:n]
	}
	return s
}

func cronSetLast(ctx context.Context, key, status, result string) {
	_ = saveSetting(ctx, "cron_"+key+"_last_run", nowLocal())
	_ = saveSetting(ctx, "cron_"+key+"_last_status", status)
	_ = saveSetting(ctx, "cron_"+key+"_last_result", truncateStr(result, 500))
}

func cronRunJob(ctx context.Context, key string) (map[string]any, error) {
	cronStateMap.Lock()
	if cronStateMap.running[key] {
		cronStateMap.Unlock()
		return nil, fmt.Errorf("Job sedang berjalan.")
	}
	cronStateMap.running[key] = true
	cronStateMap.Unlock()
	defer func() {
		cronStateMap.Lock()
		delete(cronStateMap.running, key)
		cronStateMap.Unlock()
	}()
	var out map[string]any
	var err error
	switch key {
	case "wa_queue":
		r, e := processWaQueue(ctx, false)
		out = map[string]any{"message": r.Message, "sent": r.Sent, "failed": r.Failed}
		err = e
	case "reminder_h1":
		out, err = runReminderJob(ctx, 1)
	case "reminder_h0":
		out, err = runReminderJob(ctx, 0)
	case "sync_koneksi":
		out, err = syncCustomerConnections(ctx)
	case "auto_isolir":
		out, err = autoIsolirInternal(ctx)
	default:
		return nil, fmt.Errorf("Job tidak ditemukan.")
	}
	if err != nil {
		cronSetLast(ctx, key, "gagal", err.Error())
		return out, err
	}
	cronSetLast(ctx, key, "ok", toStr(out["message"]))
	return out, nil
}

func cronDue(ctx context.Context, def cronDef) bool {
	cfg := cronGetConfig(ctx, def.Key, def)
	if !cfg["enabled"].(bool) {
		return false
	}
	last := toStr(cfg["lastRun"])
	if last == "" {
		return true
	}
	t, err := time.ParseInLocation("2006-01-02 15:04:05", last, time.Local)
	if err != nil {
		return true
	}
	return time.Since(t) >= time.Duration(cfg["intervalMin"].(int))*time.Minute
}

func startCronScheduler(ctx context.Context) {
	cronStateMap.Lock()
	cronStateMap.startedAt = nowLocal()
	cronStateMap.Unlock()
	go func() {
		ticker := time.NewTicker(30 * time.Second)
		defer ticker.Stop()
		for range ticker.C {
			for _, d := range cronDefs {
				if cronDue(ctx, d) {
					// tiap job di goroutine sendiri: job panjang (antrean WA)
					// tidak lagi menahan job berikutnya di belakangnya.
					key := d.Key
					go func() { _, _ = cronRunJob(ctx, key) }()
				}
			}
		}
	}()
}

var _ = sort.Strings
