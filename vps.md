# Jalan di VPS (mode server persisten)

GoBill berjalan sebagai proses Node yang persisten di VPS: scheduler cron lokal (timer 30 detik) dan WhatsApp Baileys aktif. Bukan serverless.

## Syarat
- Node.js 22 (sudah ada `.nvmrc`)
- PM2 untuk menjaga proses tetap hidup: `npm i -g pm2`

## Menjalankan
```bash
cd /root/webapp/gobill
npm install
npm run build
pm2 start npm --name gobill -- start
pm2 save
```
Buka `http://localhost:3000`, login `admin` / `admin123` (ganti setelah login pertama).

## Yang aktif di VPS
- **Cron lokal** (menu Cron / Scheduler): antrean WA, reminder H-1/H-0, update koneksi (default aktif), auto-isolir, cleanup rule NAT.
- **Baileys**: jalan persisten bila mode gateway `baileys` dan `wa_enabled=1` di Pengaturan WA.
- Dashboard menampilkan 4 card: Pelanggan Aktif, Isolir, Online Sekarang, Offline (Aktif) — dibaca dari `status_koneksi` terakhir hasil sinkron cron. Halaman Pelanggan juga hanya membaca DB (tidak GET langsung ke MikroTik), jadi semua halaman cepat; kesegaran status tergantung interval job `sync_koneksi` di menu Cron.

## Catatan
- `.env` tetap dipakai: `SUPABASE_DB_URL` (opsional — kosongkan untuk SQLite lokal `data/gobill.sqlite`), `SESSION_SECRET`, `COOKIE_SECURE`.
- `CRON_SECRET` tidak diperlukan lagi (endpoint tick Vercel sudah dihapus).
- Update: `git pull` lalu `npm run build` dan `pm2 restart gobill`.
