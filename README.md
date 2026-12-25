# GoBill (Next.js)

Aplikasi billing/ISP (pelanggan PPPoE, paket, router MikroTik, tagihan, WA, OLT, topologi) berbasis **Next.js (App Router)** full-stack.

- Frontend: React + Next.js App Router (`app/`, komponen di `src/` & `components/`)
- Backend: Next.js Route Handlers (`app/api/**`) + server modules (`lib/server/**`)
- Database: SQLite lokal (`data/gobill.sqlite`) secara default, atau Turso (libSQL) / Postgres via env.

## Menjalankan (development)

```bash
npm install
cp .env.example .env   # set SESSION_SECRET (wajib, min 16 karakter)
npm run dev
```

Buka: `http://localhost:3000`

Pemeriksaan lokal (tanpa CI):

```bash
npm test                 # uji regresi (race pembayaran, trap RouterOS, WA, auth, waktu Jakarta, validasi, init DB dummy)
npm run typecheck        # tsc --noEmit (npm run lint adalah alias ini, bukan ESLint)
npm run check:endpoints  # rujukan /api di UI vs route yang ada
```

ESLint belum dipasang: menambah dependensi + konfigurasi + membersihkan
temuannya adalah pekerjaan tersendiri; untuk sekarang typecheck penuh
(tanpa `@ts-nocheck`) dan test di atas yang jadi pagar.

## Build & jalankan (produksi)

```bash
npm install
npm run build
PORT=3000 npm run start
```

### Dengan PM2

```bash
npm install -g pm2
npm ci
npm test
npm run build
pm2 start ecosystem.config.cjs
pm2 save
pm2 startup   # jalankan perintah sudo yang ditampilkan, agar hidup setelah reboot
pm2 status
pm2 logs gobill
```

Konfigurasi ada di `ecosystem.config.cjs` (port 3000, restart otomatis,
restart bila memori melewati 1G). Secret tidak ditulis di file itu —
`.env` dibaca otomatis oleh script start. **Wajib 1 instance mode fork,
jangan cluster** (lihat "Batasan deployment" di bawah).

Update berikutnya:

```bash
git pull
npm ci
npm test
npm run build
pm2 restart gobill --update-env
```

## Environment

```bash
PORT=3000
SESSION_SECRET=wajib-minimal-16-karakter

# Database (default: SQLite lokal di data/gobill.sqlite)
TURSO_DATABASE_URL=libsql://<db>-<org>.turso.io
TURSO_AUTH_TOKEN=<token>
# atau Postgres:
# SUPABASE_DB_URL=...
# DATABASE_URL=...
# Paksa SQLite lokal:
# GOBILL_FORCE_SQLITE=1
# Direktori data SQLite lokal + uploads (default ./data):
# GOBILL_DATA_DIR=/var/lib/gobill

# HANYA di belakang reverse proxy/tunnel tepercaya (header X-Forwarded-For
# dan X-Real-IP dipercaya untuk rate-limit login & deteksi HTTPS):
# TRUST_PROXY=1
# COOKIE_SECURE=1

# Kunci enkripsi password router, terpisah dari SESSION_SECRET (disarankan):
# ENCRYPTION_KEY=...        # min 16, idealnya 32+ char acak
# Migrasi password router lama (sementara, hapus setelah termigrasi):
# GOBILL_LEGACY_ROUTER_KEY=...
# Seed super_admin pertama (tabel users kosong; hapus setelah login):
# ADMIN_USERNAME=admin
# ADMIN_PASSWORD=...        # wajib min 12 karakter

```

## Batasan deployment (single-instance)

Dukungan resmi: **satu instance** GoBill per database/router.

Yang kini aman bila terpaksa multi-instance (lease berbasis DB di tabel
`cron_leases`): job cron tidak berjalan bersamaan di dua instance, proses
antrean WA tidak dobel, dan outbox sinkronisasi MikroTik (`sync_jobs`)
di-retry salah satu instance saja. `last_run` cron ditulis saat job mulai.

Yang **belum** aman multi-instance: rate-limit login masih in-memory per
proses, dan lock sesi remote modem masih in-memory (instance yang baru
start menyapu rule NAT `BILLING-REMOTE` instance lain). SQLite lokal juga
tidak untuk dibagi antar instance; gunakan Turso/Postgres bila bereksperimen
multi-instance, dan tetap anggap itu di luar dukungan resmi.

## Remote modem pelanggan

Remote dibuka langsung ke MikroTik terdaftar, tanpa proxy: tombol
Remote memasang rule dst-nat `BILLING-REMOTE`
(`remote_port` -> IP pelanggan:80) lalu membuka
`http://<ip_address router>:<remote_port>/` di browser operator.
Sesi berlaku 5 menit (klik Remote lagi untuk memperpanjang),
maksimal 30 menit. Rule NAT tidak dibatasi `src-address` — yang
membuka URL adalah browser operator — jadi selama sesi aktif port
itu terbuka ke modem pelanggan bagi siapa pun yang tahu alamatnya;
klik **Selesai Remote** begitu beres. Rule dimatikan saat Selesai
Remote, saat sesi kedaluwarsa, dan disapu saat server start (orphan
akibat restart). Syaratnya `ip_address` router harus terjangkau dari
browser operator; IP MikroTik privat tidak akan kebuka dari luar
jaringan itu. Port remote default
**18080**; port <1024 dan port layanan dikenal (22, 8291, 8728,
7547, dll) ditolak. Router lama berport berbahaya tetap bisa diedit
field lain, tetapi remote-nya ditolak sampai portnya diganti.
Lock sesi remote in-memory: jalankan **satu instance** GoBill per
router.

Login awal: bila tabel users kosong, super_admin pertama dibuat dari `ADMIN_USERNAME` (default `admin`) + `ADMIN_PASSWORD` (wajib minimal 12 karakter). Tidak ada password default; hapus `ADMIN_PASSWORD` dari env setelah login pertama.

## Keamanan

- Password router terenkripsi AES-256-GCM. Isi `ENCRYPTION_KEY` agar kunci enkripsi terpisah dari `SESSION_SECRET`; tanpa itu kunci diturunkan dari `SESSION_SECRET` (data lama tetap terbaca, tetapi `SESSION_SECRET` tidak boleh diganti). Password lama yang terenkripsi kunci lama dimigrasi dengan mengisi `GOBILL_LEGACY_ROUTER_KEY` sementara: password dibaca sekali lalu dienkripsi ulang otomatis saat router diakses, setelah itu env tersebut dihapus. Bila database pernah berpindah tangan, ganti juga password API MikroTik yang pernah terenkripsi kunci lama.
- File di `data/uploads` (kwitansi, foto rumah pelanggan) hanya dapat diakses lewat `/assets/img/...` dengan sesi login yang valid; hanya logo aplikasi yang publik. Kwitansi WA dikirim sebagai file gambar ke gateway, bukan link publik.
- `TRUST_PROXY=1` hanya untuk deployment di belakang proxy/tunnel tepercaya. Rate-limit login memakai bucket IP+username dan IP dengan backoff progresif (in-memory: jalankan satu instance).

## Struktur

```text
app/                 # Next.js App Router (halaman + route handlers API)
  api/               # API routes (Route Handlers)
  (main)/            # halaman terproteksi (dashboard, customers, invoices, dll)
  login/             # halaman login
components/          # UI bersama
lib/server/          # DB, auth, helper server-side
lib/client/          # helper client-side (api fetch)
src/                 # komponen halaman (dipakai oleh app/)
public/              # aset statis
data/gobill.sqlite   # database SQLite lokal
```

## Catatan migrasi

Stack aplikasi: Next.js full-stack (App Router + Route Handlers). Fitur mencakup auth, dashboard, pelanggan (termasuk import CSV dan unggah foto lokal), paket, router/MikroTik RouterOS (tes koneksi, PPP secret, profil, sinkronisasi, remote modem), tagihan/pembayaran, pengguna, profil, topologi, OLT, unmanaged PPPoE, cron scheduler, serta gateway WA/GOWA (status, QR, pesan teks/gambar, template, dan antrean) dalam modul Node.js.

Kwitansi gambar dirender lokal dan dapat dikirim sebagai gambar melalui GOWA. Tidak ada integrasi object storage/R2 (variabel `R2_*` tidak dipakai kode); foto dan kwitansi disimpan lokal di `<GOBILL_DATA_DIR>/uploads` (default `data/uploads`) — ikutkan direktori itu ke backup. Pastikan kredensial router dan gateway hanya diakses oleh role berizin, dan set `SESSION_SECRET` yang kuat sebelum publikasi.

Zona waktu bisnis aplikasi adalah **Asia/Jakarta** secara eksplisit (jatuh tempo, auto-isolir, jadwal antrean WA, tanggal tagihan/pembayaran), dihitung di aplikasi dan dikirim ke database sebagai parameter — timezone server/database tidak perlu disetel WIB dan tidak mengubah perilaku.
