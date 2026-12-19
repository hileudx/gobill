# GoBill (Go + Vite/React)

Frontend saat ini Vite + React Router (SPA) di `src/`, backend Go di `server/`.
Build frontend menghasilkan `server/webdist/` yang di-embed ke binary Go, sehingga produksi cukup menjalankan satu binary (tanpa folder `out/` terpisah).

## Menjalankan (produksi)

```bash
cd /root/webapp/gobill
npm install
npm run build
go build -trimpath -ldflags='-s -w' -o gobill-go-bin ./server
SESSION_SECRET=ganti-dengan-secret-acak-min-16-karakter PORT=3000 ./gobill-go-bin
```

Buka: `http://localhost:3000`

Login awal mengikuti seed di database (`ADMIN_PASSWORD` / `GOBILL_SEED_ADMIN123=1` bila tabel users kosong).

## Development frontend

```bash
npm run dev   # Vite dev server; /api dan /assets diproxy ke http://localhost:3000
npm run preview
```

## Environment backend (Go)

```bash
PORT=3000
SESSION_SECRET=wajib-minimal-16-karakter
GOBILL_FORCE_SQLITE=1        # paksa SQLite lokal data/gobill.sqlite
SUPABASE_DB_URL=...          # atau DATABASE_URL untuk PostgreSQL
COOKIE_SECURE=1              # bila di balik HTTPS proxy
```

## Struktur ringkas

```text
index.html          # entry Vite
src/main.tsx        # React Router + providers
src/(main)/...      # halaman terproteksi (layout di src/layouts/MainLayout.tsx)
src/(auth)/login/   # halaman login
components/ hooks/ lib/client/  # UI bersama (shadcn/Radix + Tailwind v4)
lib/theme.tsx lib/router.ts     # pengganti next-themes / next/navigation
server/*.go         # API + static SPA fallback
server/webdist/     # hasil build Vite, di-embed ke binary
public/             # aset statis, disalin Vite ke server/webdist saat build
archive/            # arsip legacy (Next API, gobill-ui lama) — tidak ikut build
data/gobill.sqlite  # database SQLite lokal
```

## Docker (produksi)

```bash
cp .env.example .env   # isi TURSO_*, SESSION_SECRET, R2_* (R2_PUBLIC_URL opsional)
docker compose pull
docker compose up -d --no-build
```

- Image dibangun otomatis oleh GitHub Actions (`.github/workflows/docker.yml`) untuk `linux/amd64` dan `linux/arm64`, lalu di-push ke `ghcr.io/hileudx/gobill`.
- Workflow berjalan saat push ke `main`, tag `v*`, atau manual (`workflow_dispatch`). Tag image: `latest` (branch default), nama branch, `sha-*`, dan semver (`v1.2.3` → `1.2.3`, `1.2`). Pull request hanya build tanpa push.
- Jika package GHCR masih private, login dulu di server: `echo <PAT_read_packages> | docker login ghcr.io -u hileudx --password-stdin`, atau ubah visibility package menjadi Public di GitHub → Packages → `gobill` → Package settings.
- Build lokal tanpa registry: `docker compose up -d --build`.
- Build Docker mengompilasi backend Go dan frontend Vite lewat multi-stage Docker; hasil frontend di-embed ke binary Go. Vite dan Go dikompilasi di arsitektur runner lalu di-cross-compile ke arsitektur target, jadi build `arm64` tidak memerlukan emulasi penuh.
- Volume `./data` di-mount ke `/app/data`. Entrypoint container memperbaiki owner `/app/data` lalu turun ke uid `10001` (tidak perlu chown manual di host).
- `R2_PUBLIC_URL` tidak wajib: kwitansi & foto disimpan di R2 tapi pengiriman WA memakai upload file lokal, dan file disajikan lewat `/assets/img/`.
