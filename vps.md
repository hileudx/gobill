# Jalan di VPS (mode server persisten)

GoBill berjalan sebagai binary Go persisten di VPS: frontend Vite (`out/`) disajikan langsung oleh binary yang sama dengan API. Scheduler cron lokal aktif di proses Go.

## Syarat
- Go (untuk rebuild backend bila source `server/*.go` berubah)
- Node.js untuk build frontend Vite
- Process manager opsional (systemd/PM2) untuk menjaga binary tetap hidup

## Menjalankan
```bash
cd /root/webapp/gobill
npm install
npm run build
# opsional bila server/*.go berubah:
# go build -trimpath -o gobill-go-bin ./server
SESSION_SECRET=ganti-dengan-secret-acak-min-16-karakter PORT=3000 ./gobill-go-bin
```
Contoh PM2:
```bash
pm2 start ./gobill-go-bin --name gobill
pm2 save
```
Buka `http://localhost:3000`. Login mengikuti user di database; ganti password setelah login pertama bila masih default seed.

## Yang aktif di VPS
- **Cron lokal** (menu Cron / Scheduler): antrean WA, reminder H-1/H-0, update koneksi (default aktif), auto-isolir, cleanup rule NAT.
- Dashboard membaca status dari DB (`status_koneksi` terakhir hasil sinkron cron); kesegaran status tergantung interval job `sync_koneksi` di menu Cron.

## Catatan
- `.env` tetap dipakai bila ada: `SUPABASE_DB_URL`/`DATABASE_URL` (opsional — kosongkan/`GOBILL_FORCE_SQLITE=1` untuk SQLite lokal `data/gobill.sqlite`), `SESSION_SECRET` (wajib ≥16 karakter), `COOKIE_SECURE`, `PORT`.
- Update frontend: `npm run build` lalu restart binary bila perlu. Update backend: rebuild `gobill-go-bin` dari `server/*.go`.
