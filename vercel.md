# Cara Upload GoBill ke Vercel

Proyek ini sudah disiapkan untuk Vercel: database Supabase (`SUPABASE_DB_URL`), cron lewat Vercel Cron (`vercel.json` -> `/api/cron/tick` 1x sehari jam 07:00 WIB — batas gratis/Hobby), Node 22 (`.nvmrc`), dan Baileys dimatikan otomatis di serverless (`VERCEL` env) — untuk WA di Vercel pakai mode **GOWA** (gateway eksternal).

## Langkah 1 — Push kode ke GitHub

Folder ini **belum** jadi repo git. Dari terminal di folder proyek:

```bash
cd /root/webapp/gobill
git init
git add -A
git commit -m "GoBill siap deploy Vercel"
```

Lalu buat repo kosong di github.com (mis. nama `gobill`), dan push:

```bash
git branch -M main
git remote add origin https://github.com/<username>/gobill.git
git push -u origin main
```

> `.env` sudah ditambahkan ke `.gitignore`, jadi secret **tidak** ikut ter-upload. File `data/` (SQLite/skrip WA lama) juga diabaikan — di Vercel database-nya Supabase.

## Langkah 2 — Import ke Vercel & set Environment Variables

1. Buka [vercel.com](https://vercel.com) → **Add New → Project** → pilih repo `gobill` → **Import**.
2. Framework terdeteksi otomatis sebagai Next.js — tidak perlu diubah apa pun.
3. Di bagian **Environment Variables**, tambahkan (Production + Preview):

   | Key | Isi |
   |---|---|
   | `SUPABASE_DB_URL` | Connection string Supabase (pooler), sama persis dengan isi `.env` lokal |
   | `SESSION_SECRET` | Sama dengan `.env` lokal (**jangan diganti** — password router MikroTik lama terenkripsi dengan secret ini) |
   | `COOKIE_SECURE` | `true` |
   | `CRON_SECRET` | String acak, mis. hasil `openssl rand -hex 32` (dipakai endpoint cron) |

4. Klik **Deploy**.

## Langkah 3 — Verifikasi setelah deploy

1. Buka URL hasil deploy (`https://gobill-xxx.vercel.app`) → login `admin` / `admin123`.
2. Cek halaman **Dashboard**, **Pelanggan**, **Tagihan** — data harus sama dengan Supabase lokal (karena database-nya sama).
3. Cek menu **Router**: pastikan MikroTik bisa dijangkau dari internet (Vercel tidak bisa menjangkau IP LAN/router di balik NAT — gunakan domain/IP publik atau tunnel seperti VPN).
4. Untuk WhatsApp: buka **Pengaturan WA**, ubah mode gateway ke **GOWA** dan isi URL/token gateway eksternal kamu. Mode Baileys bawaan **tidak jalan di Vercel** (butuh proses persisten/server biasa).
5. Cron jalan 1x sehari jam 07:00 WIB lewat Vercel Cron (batas plan gratis/Hobby: 1x sehari) — semua job yang aktif di menu Cron dijalankan di tick itu; setting interval (menit) di UI hanya berlaku untuk server Node lokal, bukan di Vercel — terlihat di dashboard Vercel → tab **Cron Jobs**.

## Catatan penting

- **Jangan deploy tanpa `SUPABASE_DB_URL`** — tanpa itu aplikasi fallback ke SQLite lokal yang tidak persisten di Vercel (datanya hilang tiap deploy/restart).
- **Upload logo** hasil runtime disimpan di `data/uploads/` lokal — di Vercel folder itu ephemeral, jadi logo upload bisa hilang setelah deploy baru. Pakai logo yang sudah ada di `public/` atau upload ulang bila perlu.
- **Limit fungsi Vercel** (timeout 60 dtk untuk cron tick sudah diset di `app/api/cron/tick/route.ts`) cukup untuk reminder, tapi proses massal besar sebaiknya dipecah/diagendakan ulang.
- Bila nanti push kode baru, Vercel otomatis deploy ulang dari GitHub.
