# GoBill (Go + Vite/React)

Frontend saat ini Vite + React Router (SPA) di `src/`, backend Go di `server/`.
Build frontend menghasilkan `out/` yang disajikan binary Go (`cwd/out`) dengan fallback SPA untuk route non-API.

## Menjalankan (produksi)

```bash
cd /root/webapp/gobill
npm install
npm run build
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
server/*.go         # API + static SPA fallback (out/)
public/             # aset statis -> out/ saat build
archive/            # arsip legacy (Next API, gobill-ui lama) — tidak ikut build
data/gobill.sqlite  # database SQLite lokal
```

## Docker (produksi)

```bash
cp .env.example .env   # isi TURSO_*, SESSION_SECRET, R2_* (R2_PUBLIC_URL opsional)
docker compose up -d --build
```

- Build image memakai binary `gobill-linux-amd64` yang sudah di-commit (tidak compile Go di server kecil).
- Volume `./data` di-mount ke `/app/data`; container jalan sebagai uid `10001`. Bila `./data` dibuat root, jalankan sekali: `chown -R 10001:10001 data` (kalau tidak, upload foto & tulis file kwitansi gagal `permission denied`).
- `R2_PUBLIC_URL` tidak wajib: kwitansi & foto disimpan di R2 tapi pengiriman WA memakai upload file lokal, dan file disajikan lewat `/assets/img/`.
