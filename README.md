# GoBill (Node.js + SQLite) — Forest Emerald

Migrasi dari aplikasi billing PHP/MySQL ke **Node.js + Express + SQLite** dengan tema UI **Forest Emerald**.

## Fitur utama
- Login (session, bcrypt)
- Dashboard metrik pelanggan/tagihan
- CRUD Pelanggan, Router, Paket
- Tagihan: daftar, filter, tandai lunas, kirim WA per tagihan
- Buat tagihan massal per periode
- Reminder WA manual (antrean)
- WhatsApp Gateway (GOWA): pengaturan, template, sambung QR, log, antrean
- Topologi ODP (titik koordinat + link Google Maps)
- Tes koneksi MikroTik (RouterOS API)
- SQLite auto-migrate + auto-seed user default

## Stack
- Node.js (ESM)
- Express + express-session
- EJS templates
- SQLite (`node:sqlite`, built-in Node 22)
- bcryptjs
- Bootstrap 4 + DataTables + SweetAlert2 (CDN)
- Tema custom: `assets/css/theme-forest.css`

## Menjalankan

```bash
npm install
npm start
```

Buka: `http://localhost:3000`

Login default:
- Username: `admin`
- Password: `admin123`

## Environment (opsional)

```bash
PORT=3000
SESSION_SECRET=ganti-dengan-secret-acak
```

## Struktur

```text
src/
  server.js      # Express app + routes
  db.js          # SQLite init/schema
  helpers.js     # util (rupiah, WA template, dll)
  routeros.js    # MikroTik RouterOS API client (minimal)
views/           # EJS views
assets/css/      # theme-forest.css
data/            # gobill.sqlite (dibuat otomatis)
legacy_php/      # source PHP asli (referensi migrasi)
```

## Catatan
- Aplikasi Node.js ini berdiri sendiri (tidak butuh PHP/MySQL).
- Integrasi MikroTik/WA mengikuti konfigurasi yang disimpan di tabel `settings`.
- Folder `legacy_php/` disimpan sebagai arsip referensi dari versi PHP sebelumnya.
