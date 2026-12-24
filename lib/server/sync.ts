import crypto from 'node:crypto';
import { queryAll, queryExec, queryOne } from './db';
import { routerOS, rosTrap, type RouterOSClient } from './routeros';
import { decryptRouter, encryptPassword } from './auth';

// Outbox sinkronisasi DB <-> MikroTik (temuan T5/T6) + lease berbasis DB
// (temuan T8). Prinsip: DB adalah sumber kebenaran keadaan yang diinginkan;
// operasi MikroTik yang gagal dicatat sebagai sync_jobs pending dan di-retry
// cron `sync_jobs` dengan backoff, bukan hilang sebagai pesan teks sesaat.
// Semua handler idempoten (ensure/remove), jadi retry aman. Secret/user yang
// dihapus hanya yang tercatat untuk pelanggan/voucher itu (username dari DB
// atau snapshot payload saat edit/hapus), tidak pernah menyapu secret asing.

export type SyncResult = {
  ok: boolean; message: string;
  // Diisi applyPppoeEnsure bila secret PPPoE baru dibuat di MikroTik:
  // appliedPassword adalah password yang benar-benar terpasang (diberikan
  // operator, atau default sama dengan username).
  createdSecret?: boolean; appliedPassword?: string;
};

const nowIso = () => new Date().toISOString();
const MAX_ATTEMPTS = 8;

// ---------- Lease berbasis DB (cron & antrean WA) ----------
// Ambil kondisional: hanya berhasil bila lease kosong/kedaluwarsa. Token
// acak memastikan hanya pemilik yang bisa melepas. expires_at ISO-8601 UTC
// sehingga perbandingan string berlaku di SQLite/Turso/Postgres.
export async function acquireLease(name: string, ttlMs: number): Promise<string | null> {
  const token = crypto.randomUUID();
  const now = nowIso();
  const expires = new Date(Date.now() + ttlMs).toISOString();
  await queryExec(
    'INSERT INTO cron_leases (name, token, expires_at, acquired_at) VALUES (?,?,?,?) ON CONFLICT(name) DO NOTHING',
    [name, '', now, now],
  );
  const res = await queryExec(
    'UPDATE cron_leases SET token=?, expires_at=?, acquired_at=? WHERE name=? AND (expires_at IS NULL OR expires_at<=? OR token=?)',
    [token, expires, now, name, now, ''],
  );
  return res.changes > 0 ? token : null;
}

export async function releaseLease(name: string, token: string) {
  if (!token) return;
  await queryExec(
    'UPDATE cron_leases SET token=?, expires_at=? WHERE name=? AND token=?',
    ['', nowIso(), name, token],
  ).catch(() => {});
}

export async function leaseActive(name: string): Promise<boolean> {
  const row = await queryOne('SELECT token, expires_at FROM cron_leases WHERE name=?', [name]).catch(() => null);
  return !!row?.token && String(row.expires_at || '') > nowIso();
}

// ---------- Outbox ----------
export async function enqueueSyncJob(
  kind: string,
  payload: Record<string, any>,
  opts: { customerId?: number | null; routerId?: number | null; dedupKey?: string; delaySec?: number } = {},
): Promise<number> {
  const dedupKey = opts.dedupKey || null;
  const next = new Date(Date.now() + Math.max(0, opts.delaySec || 0) * 1000).toISOString();
  const now = nowIso();
  if (dedupKey) {
    // Koalesi: job pending yang sama cukup diperbarui payload-nya (keadaan
    // terbaru menang), tidak menumpuk duplikat.
    const existing = await queryOne(
      "SELECT id FROM sync_jobs WHERE dedup_key=? AND status='pending' ORDER BY id ASC LIMIT 1",
      [dedupKey],
    );
    if (existing) {
      await queryExec(
        'UPDATE sync_jobs SET payload=?, customer_id=?, router_id=?, next_attempt_at=?, updated_at=? WHERE id=?',
        [JSON.stringify(payload), opts.customerId ?? null, opts.routerId ?? null, next, now, existing.id],
      );
      return Number(existing.id);
    }
  }
  const res = await queryExec(
    `INSERT INTO sync_jobs (kind, payload, dedup_key, customer_id, router_id, status, attempts, last_error, next_attempt_at, created_at, updated_at)
     VALUES (?,?,?,?,?,'pending',0,'',?,?,?)`,
    [kind, JSON.stringify(payload), dedupKey, opts.customerId ?? null, opts.routerId ?? null, next, now, now],
  );
  return res.lastInsertId;
}

// Password PPPoE tidak disimpan plaintext di payload outbox: dienkripsi
// dengan kunci yang sama seperti password router (auth.encryptPassword).
export function encryptSyncPassword(pw: string): string {
  return pw ? encryptPassword(pw) : '';
}
function decryptSyncPassword(enc: string): string {
  if (!enc) return '';
  const out = decryptRouter({ api_password: enc });
  return String(out?.api_password || '');
}

async function connectRouter(routerId: number): Promise<{ client: RouterOSClient; router: any }> {
  const router = await queryOne('SELECT * FROM routers WHERE id=?', [routerId]);
  if (!router) throw new Error(`Router #${routerId} tidak ditemukan di DB.`);
  const client = routerOS(router, 8000);
  if (!await client.connect()) throw new Error(`Gagal konek ke MikroTik ${router.ip_address}.`);
  return { client, router };
}

async function findByName(client: RouterOSClient, path: string, username: string) {
  const rows = await client.comm(`${path}/print`, { '?name': username }, ['?name']);
  const trap = rosTrap(rows);
  if (trap) throw new Error(trap);
  return rows.find(r => r.name === username) || null;
}

async function killActive(client: RouterOSClient, path: string, username: string) {
  const rows = await client.comm(`${path}/print`, { '?name': username }, ['?name']);
  const trap = rosTrap(rows);
  if (trap) throw new Error(trap);
  for (const s of rows) {
    if (s.name === username && s['.id']) {
      const out = await client.talk([`${path}/remove`, `=.id=${s['.id']}`]);
      const err = rosTrap(out);
      if (err) throw new Error(err);
    }
  }
}

// ---------- PPPoE ----------
// Terapkan keadaan pelanggan di DB ke MikroTik: secret ada (buat bila belum),
// profile sesuai paket, password diterapkan bila diberikan, disabled sesuai
// status (isolir = disabled + sesi aktif diputus).
// Keputusan pemilik (2026-12-24): password PPPoE yang baru dibuat SAMA
// dengan username-nya (username otomatis format YYYYMMDDHHMMSS), kecuali
// operator memberikan password eksplisit. Secret yang sudah ada (mis.
// adopsi sesi belum terdaftar / pelanggan lama) password lamanya TIDAK
// ditimpa bila tidak ada password eksplisit.
export async function applyPppoeEnsure(
  customerId: number,
  passwordPlain = '',
): Promise<SyncResult> {
  const customer = await queryOne('SELECT * FROM customers WHERE id=?', [customerId]);
  if (!customer) return { ok: true, message: 'Pelanggan sudah tidak ada; tidak ada yang disinkronkan.' };
  const username = String(customer.pppoe_username || '').trim();
  const routerId = Number(customer.router_id || 0);
  if (!username || !routerId) {
    return { ok: false, message: 'Pelanggan belum punya username PPPoE/router, secret tidak bisa disinkronkan.' };
  }
  const pkg = customer.package_id
    ? await queryOne('SELECT profile_mikrotik FROM packages WHERE id=?', [customer.package_id])
    : null;
  const profile = String(pkg?.profile_mikrotik || 'default').trim() || 'default';
  const disabled = String(customer.status) === 'isolir';
  try {
    const { client } = await connectRouter(routerId);
    try {
      const secret = await findByName(client, '/ppp/secret', username);
      let createdSecret = false;
      let appliedPassword: string | undefined;
      if (!secret?.['.id']) {
        appliedPassword = passwordPlain || username;
        const params: Record<string, string> = {
          name: username, service: 'pppoe', profile,
          password: appliedPassword,
          comment: String(customer.nama_pelanggan || ''),
          disabled: disabled ? 'yes' : 'no',
        };
        const out = await client.comm('/ppp/secret/add', params,
          ['name', 'service', 'profile', 'password', 'comment', 'disabled']);
        const err = rosTrap(out);
        if (err) return { ok: false, message: `Gagal buat secret PPPoE: ${err}` };
        createdSecret = true;
      } else {
        const args = ['/ppp/secret/set', `=.id=${secret['.id']}`,
          `=profile=${profile}`, `=disabled=${disabled ? 'yes' : 'no'}`,
          `=comment=${String(customer.nama_pelanggan || '')}`];
        if (passwordPlain) {
          args.push(`=password=${passwordPlain}`);
          appliedPassword = passwordPlain;
        }
        const out = await client.talk(args);
        const err = rosTrap(out);
        if (err) return { ok: false, message: `Gagal update secret PPPoE: ${err}` };
      }
      if (disabled) await killActive(client, '/ppp/active', username);
      return {
        ok: true,
        createdSecret,
        appliedPassword,
        message: disabled
          ? 'Secret PPPoE didisable dan sesi aktif diputus di MikroTik.'
          : 'Secret PPPoE aktif di MikroTik (profile sesuai paket).',
      };
    } finally { client.disconnect(); }
  } catch (e: any) {
    return { ok: false, message: e?.message || String(e) };
  }
}

// Hapus secret tercatat (migrasi edit / hapus pelanggan): disable + putus
// sesi + remove. Secret yang sudah tidak ada dianggap selesai.
export async function applyPppoeRemove(routerId: number, username: string): Promise<SyncResult> {
  if (!routerId || !username) return { ok: true, message: 'Tidak ada secret tercatat untuk dihapus.' };
  try {
    const { client } = await connectRouter(routerId);
    try {
      const secret = await findByName(client, '/ppp/secret', username);
      if (!secret?.['.id']) return { ok: true, message: 'Secret PPPoE lama sudah tidak ada di MikroTik.' };
      await client.talk(['/ppp/secret/set', `=.id=${secret['.id']}`, '=disabled=yes']);
      await killActive(client, '/ppp/active', username);
      const out = await client.talk(['/ppp/secret/remove', `=.id=${secret['.id']}`]);
      const err = rosTrap(out);
      return err
        ? { ok: false, message: `Gagal hapus secret PPPoE lama: ${err}` }
        : { ok: true, message: 'Secret PPPoE lama dihapus dari MikroTik.' };
    } finally { client.disconnect(); }
  } catch (e: any) {
    return { ok: false, message: e?.message || String(e) };
  }
}

// Migrasi edit pelanggan: pastikan secret baru sesuai DB dulu, baru hapus
// secret lama (username/router berubah). Urutan ini juga dipakai handler
// outbox agar retry tidak menghapus lama sebelum baru terverifikasi.
export async function applyPppoeMigrate(
  customerId: number,
  oldRouterId: number,
  oldUsername: string,
  passwordPlain = '',
): Promise<SyncResult> {
  const customer = await queryOne('SELECT router_id, pppoe_username FROM customers WHERE id=?', [customerId]);
  if (customer && (!Number(customer.router_id || 0) || !String(customer.pppoe_username || '').trim())) {
    // Router/username dilepas dari pelanggan: tidak ada secret baru yang
    // perlu dibuat, langsung hapus secret lama yang tercatat.
    return applyPppoeRemove(oldRouterId, oldUsername);
  }
  const ensured = await applyPppoeEnsure(customerId, passwordPlain);
  if (!ensured.ok) return ensured;
  const samePlace = customer
    && Number(customer.router_id || 0) === oldRouterId
    && String(customer.pppoe_username || '') === oldUsername;
  if (samePlace || !oldUsername || !oldRouterId) return ensured;
  const removed = await applyPppoeRemove(oldRouterId, oldUsername);
  return removed.ok
    ? { ok: true, createdSecret: ensured.createdSecret, appliedPassword: ensured.appliedPassword, message: `${ensured.message} ${removed.message}` }
    : { ok: false, message: `${ensured.message} Tetapi: ${removed.message}` };
}

// ---------- Hotspot ----------
export async function applyHotspotCreate(voucherId: number): Promise<SyncResult> {
  const voucher = await queryOne('SELECT * FROM hotspot_vouchers WHERE id=?', [voucherId]);
  if (!voucher) return { ok: true, message: 'Voucher sudah tidak ada di DB.' };
  if (String(voucher.sync_status || '') === 'pending_delete') {
    return { ok: true, message: 'Voucher menunggu hapus; pembuatan dibatalkan.' };
  }
  const routerId = Number(voucher.router_id || 0);
  if (!routerId) return { ok: false, message: 'Router voucher tidak tercatat.' };
  try {
    const { client } = await connectRouter(routerId);
    try {
      const existing = await findByName(client, '/ip/hotspot/user', String(voucher.username));
      if (existing?.['.id']) {
        // Sudah ada: hanya dianggap milik batch ini bila password sama
        // (mis. respons add sebelumnya hilang). Bila beda, jangan timpa
        // user asing — laporkan gagal.
        if (String(existing.password || '') !== String(voucher.password || '')) {
          await queryExec("UPDATE hotspot_vouchers SET sync_status='gagal' WHERE id=?", [voucherId]);
          return { ok: false, message: `Username ${voucher.username} sudah dipakai user lain di MikroTik.` };
        }
      } else {
        const params: Record<string, string> = {
          name: String(voucher.username),
          password: String(voucher.password || ''),
          profile: String(voucher.profile || 'default'),
          comment: `${voucher.nama_paket || ''} | Rp ${Number(voucher.harga || 0)} | ${voucher.batch_id || ''}`,
        };
        const keys = ['name', 'password', 'profile', 'comment'];
        if (String(voucher.durasi || '').trim()) { params['limit-uptime'] = String(voucher.durasi).trim(); keys.push('limit-uptime'); }
        const out = await client.comm('/ip/hotspot/user/add', params, keys);
        const err = rosTrap(out);
        if (err) return { ok: false, message: err };
      }
      await queryExec(
        "UPDATE hotspot_vouchers SET status='aktif', sync_status='synced' WHERE id=?",
        [voucherId],
      );
      return { ok: true, message: 'Voucher aktif di MikroTik.' };
    } finally { client.disconnect(); }
  } catch (e: any) {
    return { ok: false, message: e?.message || String(e) };
  }
}

export async function applyHotspotRemove(voucherId: number, routerId: number, username: string): Promise<SyncResult> {
  if (!routerId || !username) return { ok: false, message: 'Router/username voucher tidak tercatat.' };
  try {
    const { client } = await connectRouter(routerId);
    try {
      const user = await findByName(client, '/ip/hotspot/user', username);
      if (user?.['.id']) {
        await killActive(client, '/ip/hotspot/active', username);
        const out = await client.talk(['/ip/hotspot/user/remove', `=.id=${user['.id']}`]);
        const err = rosTrap(out);
        if (err) return { ok: false, message: err };
      }
      // Baris DB baru dihapus setelah penghapusan MikroTik terkonfirmasi
      // (atau user memang sudah tidak ada di sana).
      if (voucherId) await queryExec('DELETE FROM hotspot_vouchers WHERE id=?', [voucherId]);
      return { ok: true, message: 'Voucher dihapus dari MikroTik dan aplikasi.' };
    } finally { client.disconnect(); }
  } catch (e: any) {
    return { ok: false, message: e?.message || String(e) };
  }
}

export async function applyHotspotSetDisabled(voucherId: number, disabled: boolean): Promise<SyncResult> {
  const voucher = await queryOne('SELECT * FROM hotspot_vouchers WHERE id=?', [voucherId]);
  if (!voucher) return { ok: true, message: 'Voucher sudah tidak ada di DB.' };
  const routerId = Number(voucher.router_id || 0);
  if (!routerId) return { ok: false, message: 'Router voucher tidak tercatat.' };
  try {
    const { client } = await connectRouter(routerId);
    try {
      const user = await findByName(client, '/ip/hotspot/user', String(voucher.username));
      if (!user?.['.id']) return { ok: false, message: 'Voucher tidak ditemukan di MikroTik.' };
      const out = await client.talk(['/ip/hotspot/user/set', `=.id=${user['.id']}`, `=disabled=${disabled ? 'yes' : 'no'}`]);
      const err = rosTrap(out);
      if (err) return { ok: false, message: err };
      if (disabled) await killActive(client, '/ip/hotspot/active', String(voucher.username));
      await queryExec(
        'UPDATE hotspot_vouchers SET status=?, sync_status=? WHERE id=?',
        [disabled ? 'nonaktif' : 'aktif', 'synced', voucherId],
      );
      return { ok: true, message: disabled ? 'Voucher dinonaktifkan dan sesi aktif diputus.' : 'Voucher diaktifkan lagi.' };
    } finally { client.disconnect(); }
  } catch (e: any) {
    return { ok: false, message: e?.message || String(e) };
  }
}

// ---------- Proses outbox ----------
async function runSyncJob(job: any): Promise<SyncResult> {
  let payload: any = {};
  try { payload = JSON.parse(String(job.payload || '{}')); } catch { payload = {}; }
  switch (String(job.kind)) {
    case 'pppoe_ensure':
      return applyPppoeEnsure(Number(payload.customer_id || job.customer_id || 0),
        decryptSyncPassword(String(payload.password_enc || '')));
    case 'pppoe_migrate':
      return applyPppoeMigrate(
        Number(payload.customer_id || job.customer_id || 0),
        Number(payload.old_router_id || 0),
        String(payload.old_username || ''),
        decryptSyncPassword(String(payload.password_enc || '')),
      );
    case 'pppoe_remove':
      return applyPppoeRemove(Number(payload.router_id || job.router_id || 0), String(payload.username || ''));
    case 'hotspot_create':
      return applyHotspotCreate(Number(payload.voucher_id || 0));
    case 'hotspot_remove':
      return applyHotspotRemove(Number(payload.voucher_id || 0),
        Number(payload.router_id || job.router_id || 0), String(payload.username || ''));
    case 'hotspot_set_disabled':
      return applyHotspotSetDisabled(Number(payload.voucher_id || 0), !!payload.disabled);
    default:
      return { ok: false, message: `Jenis sync job tidak dikenal: ${job.kind}` };
  }
}

export async function processSyncJobs(limit = 20, onlyJobId = 0) {
  const token = await acquireLease('sync_jobs', 10 * 60 * 1000);
  if (!token) return { success: false, skipped: true, message: 'Proses sinkronisasi sedang berjalan di instance lain.', done: 0, failed: 0, pending: 0 };
  let done = 0, failed = 0, retried = 0;
  try {
    const rows = onlyJobId
      ? await queryAll("SELECT * FROM sync_jobs WHERE id=? AND status IN ('pending','failed')", [onlyJobId])
      : await queryAll(
          "SELECT * FROM sync_jobs WHERE status='pending' AND (next_attempt_at IS NULL OR next_attempt_at<=?) ORDER BY id ASC LIMIT ?",
          [nowIso(), Math.max(1, Math.min(100, limit))],
        );
    for (const job of rows) {
      const attempts = Number(job.attempts || 0) + 1;
      const result = await runSyncJob(job).catch((e: any) => ({ ok: false, message: e?.message || String(e) }));
      if (result.ok) {
        done++;
        await queryExec(
          "UPDATE sync_jobs SET status='done', attempts=?, last_error='', updated_at=? WHERE id=?",
          [attempts, nowIso(), job.id],
        );
      } else if (attempts >= MAX_ATTEMPTS) {
        failed++;
        await queryExec(
          "UPDATE sync_jobs SET status='failed', attempts=?, last_error=?, updated_at=? WHERE id=?",
          [attempts, result.message.slice(0, 500), nowIso(), job.id],
        );
      } else {
        retried++;
        // Backoff sederhana: 1, 2, 4, ... menit, maks 60 menit.
        const delayMin = Math.min(60, 2 ** (attempts - 1));
        await queryExec(
          "UPDATE sync_jobs SET status='pending', attempts=?, last_error=?, next_attempt_at=?, updated_at=? WHERE id=?",
          [attempts, result.message.slice(0, 500),
            new Date(Date.now() + delayMin * 60000).toISOString(), nowIso(), job.id],
        );
      }
    }
    const pendingRow = await queryOne("SELECT COUNT(*) as c FROM sync_jobs WHERE status='pending'");
    const pending = Number(pendingRow?.c || 0);
    return {
      success: failed === 0,
      message: `Sinkronisasi MikroTik: ${done} selesai, ${retried} dijadwalkan ulang, ${failed} gagal permanen, ${pending} masih pending.`,
      done, failed, retried, pending,
    };
  } finally {
    await releaseLease('sync_jobs', token);
  }
}

export async function retrySyncJob(jobId: number) {
  const job = await queryOne('SELECT id, status FROM sync_jobs WHERE id=?', [jobId]);
  if (!job) return { success: false, message: 'Sync job tidak ditemukan.' };
  if (String(job.status) === 'done') return { success: true, message: 'Sync job sudah selesai.' };
  await queryExec(
    "UPDATE sync_jobs SET status='pending', attempts=0, next_attempt_at=?, updated_at=? WHERE id=?",
    [nowIso(), nowIso(), jobId],
  );
  return processSyncJobs(1, jobId);
}

// Ringkasan untuk halaman Cron: tanpa payload mentah (bisa berisi
// password_enc), hanya label aman.
export async function getSyncJobsSummary() {
  const counts = await queryAll(
    "SELECT status, COUNT(*) as c FROM sync_jobs WHERE status IN ('pending','failed') GROUP BY status",
  ).catch(() => []);
  const byStatus: Record<string, number> = { pending: 0, failed: 0 };
  for (const r of counts) byStatus[String(r.status)] = Number(r.c || 0);
  const rows = await queryAll(
    `SELECT sj.id, sj.kind, sj.status, sj.attempts, sj.last_error, sj.next_attempt_at,
            sj.created_at, sj.customer_id, sj.router_id, c.nama_pelanggan
     FROM sync_jobs sj LEFT JOIN customers c ON c.id = sj.customer_id
     WHERE sj.status IN ('pending','failed') ORDER BY sj.id DESC LIMIT 20`,
  ).catch(() => []);
  return { pending: byStatus.pending, failed: byStatus.failed, jobs: rows };
}
