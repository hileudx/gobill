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

## Build & jalankan (produksi)

```bash
npm install
npm run build
PORT=3000 npm run start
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

# Di belakang reverse proxy TLS:
# TRUST_PROXY=1
# COOKIE_SECURE=1

# IP server sebagaimana terlihat MikroTik, untuk src-address rule NAT
# remote modem (opsional, sangat disarankan):
# GOBILL_SERVER_IP=10.0.0.5
```

## Remote modem pelanggan

Remote dibuka lewat proxy GoBill (bukan URL langsung ke router). Sesi
berlaku 5 menit dan diperpanjang saat aktif, maksimal 30 menit. Bila
server tidak bisa menjangkau modem langsung, rule dst-nat
`BILLING-REMOTE` diaktifkan hanya selama sesi — dibatasi
`src-address` ke `GOBILL_SERVER_IP` bila env itu diset — lalu
dimatikan saat **Selesai Remote**, saat sesi kedaluwarsa, dan disapu
saat server start (orphan akibat restart). Port remote default
**18080**; port <1024 dan port layanan dikenal (22, 8291, 8728,
7547, dll) ditolak. Router lama berport berbahaya tetap bisa diedit
field lain, tetapi remote-nya ditolak sampai portnya diganti.
Lock sesi remote in-memory: jalankan **satu instance** GoBill per
router.

Login awal mengikuti seed di database (`ADMIN_PASSWORD` / `GOBILL_SEED_ADMIN123=1` bila tabel users kosong).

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

Stack aplikasi: Next.js full-stack (App Router + Route Handlers). Fitur mencakup auth, dashboard, pelanggan (termasuk import CSV dan unggah foto lokal), paket, router/MikroTik RouterOS (tes koneksi, PPP secret, profil, sinkronisasi, remote modem), tagihan/pembayaran, pengguna, profil, topologi, OLT, unmanaged PPPoE, cron scheduler, serta gateway WA/GOWA (status, QR, pesan teks/gambar, template, antrean dan reminder) dalam modul Node.js.

Kwitansi gambar dirender lokal dan dapat dikirim sebagai gambar melalui GOWA. Integrasi penyimpanan Cloudflare R2 belum dipindahkan; foto dan kwitansi disimpan lokal di `data/uploads`. Pastikan kredensial router dan gateway hanya diakses oleh role berizin, dan set `SESSION_SECRET` yang kuat sebelum publikasi.
