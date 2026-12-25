import { queryAll, queryOne } from './db';
import { routerOS, rosTrap } from './routeros';
import type { SessionUser } from './auth';

// Remote modem pelanggan: TANPA proxy (keputusan pemilik 2026-12-25 —
// halaman ONT ZTE blank setelah login lewat proxy, direct normal).
// startRemote memasang rule dst-nat BILLING-REMOTE di MikroTik:
// <remote_port> -> IP pelanggan:80, lalu browser operator membuka
// langsung http://<ip_address router terdaftar>:<remote_port>/.
//
// Tradeoff keamanan yang disadari pemilik: selama sesi aktif, port
// itu terbuka ke modem pelanggan bagi siapa pun yang tahu alamatnya
// (tidak ada token/login GoBill di jalur ini, NAT tidak dibatasi
// src-address karena IP browser operator berbeda dari server).
// Mitigasinya: lock satu sesi per router, sesi 5 menit (klik Remote
// lagi untuk memperpanjang, batas keras 30 menit), rule dimatikan
// saat Selesai Remote, saat kedaluwarsa (timer per lock), dan disapu
// saat server start (orphan akibat restart). Semua state lock
// in-memory: deployment diasumsikan SATU instance (lihat README).
const LOCK_TTL_MS = 5 * 60 * 1000;
const LOCK_MAX_MS = 30 * 60 * 1000;
export const DEFAULT_REMOTE_PORT = 18080;

// Port >=1024 yang tetap ditolak sebagai port remote: layanan dikenal /
// berbahaya yang tidak boleh dibajak dst-nat (WinBox, API MikroTik,
// TR-069 modem, RDP, database, dll). Port <1024 ditolak terpisah.
const BLOCKED_REMOTE_PORTS = new Set([
  1080, 1194, 1701, 1723, 1812, 1813, 2000, 3128, 3306, 3389, 5060,
  5432, 5900, 6379, 7547, 8080, 8443, 8291, 8728, 8729, 10000, 11211, 27017,
]);
export function remotePortError(port: number): string {
  if (!Number.isInteger(port) || port < 1024 || port > 65535)
    return 'Port remote harus bilangan bulat 1024–65535 (port <1024 ditolak, termasuk 22/23/80/443/161). Gunakan misalnya 18080.';
  if (BLOCKED_REMOTE_PORTS.has(port))
    return `Port remote ${port} ditolak karena dipakai layanan dikenal/berbahaya (mis. WinBox/API MikroTik/TR-069/RDP/database). Gunakan port tinggi lain, misalnya 18080.`;
  return '';
}

export type RemoteLock = {
  user: string; username: string; targetIP: string;
  since: number; expiresAt: number; hardDeadline: number;
  state: 'starting' | 'active';
  router?: any; remotePort?: number; natEnabled: boolean;
  timer?: ReturnType<typeof setTimeout>;
  closePromise?: Promise<boolean>;
};
type RemoteGlobal = typeof globalThis & {
  __gobillRemoteLocks?: Map<number, RemoteLock>;
  __gobillRemoteNatSwept?: boolean;
};
const root = globalThis as RemoteGlobal;
const locks = root.__gobillRemoteLocks ||= new Map<number, RemoteLock>();
function alive(lock: RemoteLock) { return Date.now() < lock.expiresAt; }

function isRemoteRule(rule: any) {
  const comment = String(rule.comment || '');
  return (comment === 'BILLING-REMOTE' || comment.startsWith('BILLING-REMOTE-')) && rule['.id'];
}
async function ensureNat(client: ReturnType<typeof routerOS>, remotePort: number, targetIP: string) {
  const rules = await client.comm('/ip/firewall/nat/print');
  const error = rosTrap(rules); if (error) throw new Error(`Gagal baca rule NAT router: ${error}`);
  // Hapus semua rule remote lama lalu buat baru persis: menghindari
  // atribut basi (mis. src-address era proxy) yang sulit di-unset via
  // API, dan bila add gagal tidak ada rule aktif yang tertinggal.
  for (const stale of rules.filter(isRemoteRule)) {
    const removed = await client.talk(['/ip/firewall/nat/remove', `=.id=${stale['.id']}`]);
    const trap = rosTrap(removed); if (trap) throw new Error(`Gagal hapus rule remote lama: ${trap}`);
  }
  // Tanpa src-address: yang membuka URL adalah browser operator,
  // bukan server GoBill, jadi membatasi ke IP server justru membuat
  // URL direct tidak kebuka.
  const params: Record<string, string> = {
    chain: 'dstnat', action: 'dst-nat', protocol: 'tcp',
    'dst-port': String(remotePort), 'to-addresses': targetIP, 'to-ports': '80',
    comment: 'BILLING-REMOTE',
  };
  const keys = ['chain', 'action', 'protocol', 'dst-port', 'to-addresses', 'to-ports', 'comment'];
  const result = await client.comm('/ip/firewall/nat/add', params, keys);
  const trap = rosTrap(result); if (trap) throw new Error(`Gagal buat rule remote: ${trap}`);
}
async function disableNat(router: any) {
  const client = routerOS(router, 5000);
  if (!await client.connect()) throw new Error(`Gagal konek ke MikroTik ${router.ip_address}`);
  try {
    const rules = await client.comm('/ip/firewall/nat/print');
    const error = rosTrap(rules); if (error) throw new Error(`Gagal baca rule NAT router: ${error}`);
    for (const rule of rules.filter(isRemoteRule)) {
      if (rule.disabled === 'yes' || rule.disabled === 'true') continue;
      const result = await client.talk(['/ip/firewall/nat/set', `=.id=${rule['.id']}`, '=disabled=yes']);
      const trap = rosTrap(result); if (trap) throw new Error(`Gagal matikan rule remote: ${trap}`);
    }
  } finally { client.disconnect(); }
}
async function tryDisableNat(router: any): Promise<boolean> {
  try { await disableNat(router); return true; }
  catch (e: any) {
    console.error(`[remote] Gagal mematikan rule NAT BILLING-REMOTE di router ${router?.ip_address}: ${e?.message || e}`);
    return false;
  }
}
// Tutup lock: lepas dari map, matikan NAT. Mengembalikan false bila
// NAT gagal dimatikan (rule mungkin masih aktif; operator bisa retry
// lewat release atau matikan manual).
function closeLock(routerId: number, lock: RemoteLock): Promise<boolean> {
  if (lock.closePromise) return lock.closePromise;
  lock.closePromise = (async () => {
    if (locks.get(routerId) === lock) locks.delete(routerId);
    if (lock.timer) clearTimeout(lock.timer);
    if (lock.natEnabled && lock.router) return tryDisableNat(lock.router);
    return true;
  })();
  return lock.closePromise;
}
function scheduleExpiry(routerId: number, lock: RemoteLock) {
  if (lock.timer) clearTimeout(lock.timer);
  lock.timer = setTimeout(() => { void closeLock(routerId, lock); }, Math.max(0, lock.expiresAt - Date.now()));
  lock.timer.unref?.();
}
function extendLock(routerId: number, lock: RemoteLock) {
  lock.expiresAt = Math.min(Date.now() + LOCK_TTL_MS, lock.hardDeadline);
  scheduleExpiry(routerId, lock);
}
function sweepExpiredLocks(exceptRouterId?: number) {
  for (const [id, lock] of locks) if (id !== exceptRouterId && !alive(lock)) void closeLock(id, lock);
}
// Dipanggil sekali saat server start (instrumentation.ts): tidak ada
// lock hidup di proses baru, jadi rule BILLING-REMOTE yang masih
// enabled adalah orphan dari proses sebelumnya (restart/crash) dan
// dimatikan. Konsekuensi: jangan jalankan >1 instance GoBill terhadap
// router yang sama — instance yang baru start akan mematikan NAT
// sesi instance lain (lock memang sudah in-memory per proses).
export async function sweepRemoteNatOnStartup() {
  if (root.__gobillRemoteNatSwept) return;
  root.__gobillRemoteNatSwept = true;
  try {
    const routers = await queryAll('SELECT * FROM routers');
    await Promise.allSettled(routers.map(async (router: any) => { await tryDisableNat(router); }));
  } catch (e: any) {
    console.error(`[remote] Sweep NAT saat startup gagal: ${e?.message || e}`);
  }
}

// URL direct ke MikroTik terdaftar. ip_address boleh IP atau hostname,
// dipakai apa adanya; IPv6 literal dibungkus kurung siku.
function directUrl(router: any, remotePort: number) {
  const host = String(router.ip_address || '').trim();
  const bracketed = host.includes(':') && !host.startsWith('[') ? `[${host}]` : host;
  return `http://${bracketed}:${remotePort}/`;
}
const OPEN_PORT_WARNING =
  'Selama sesi aktif port ini terbuka ke modem pelanggan bagi yang tahu alamatnya; klik Selesai Remote begitu beres.';

export async function startRemote(routerId: number, username: string, targetIP: string, user: SessionUser) {
  sweepExpiredLocks(routerId);
  const existing = locks.get(routerId);
  if (existing && alive(existing)) {
    // Pemilik lock membuka lagi untuk pelanggan yang sama: beri URL
    // direct yang sama dan perpanjang sesi (maks 30 menit total).
    if (existing.state === 'active' && existing.user === user.username && existing.targetIP === targetIP && existing.router) {
      extendLock(routerId, existing);
      const remotePort = existing.remotePort || DEFAULT_REMOTE_PORT;
      return {
        success: true, message: `Sesi remote masih aktif, dibuka kembali. ${OPEN_PORT_WARNING}`,
        port: remotePort, url: directUrl(existing.router, remotePort),
        ip: targetIP, toPort: '80', router_id: routerId,
        expires_at: new Date(existing.expiresAt).toISOString(), nat: existing.natEnabled,
      };
    }
    return { success: false, locked: true, message: `Router ini sedang diremote oleh ${existing.user} untuk pelanggan ${existing.username} sejak ${new Date(existing.since).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}. Silakan tunggu sampai selesai.`, lock: { user: existing.user, pppoe: existing.username, since: new Date(existing.since).toISOString() } };
  }
  if (!targetIP) throw new Error('IP pelanggan kosong.');
  const now = Date.now();
  const lock: RemoteLock = {
    user: user.username, username, targetIP,
    since: now, expiresAt: now + LOCK_TTL_MS, hardDeadline: now + LOCK_MAX_MS,
    state: 'starting', natEnabled: false,
  };
  // Reservasi lock SEBELUM await pertama: menutup race dua start
  // bersamaan yang sama-sama lolos cek lock.
  locks.set(routerId, lock);
  let oldNatDisableFailed = false;
  try {
    // Lock lama kedaluwarsa: matikan NAT-nya dulu (bila ada) agar
    // tidak tertinggal menunjuk pelanggan sebelumnya.
    if (existing && existing.natEnabled && existing.router)
      oldNatDisableFailed = !(await closeLock(routerId, existing));
    else if (existing) void closeLock(routerId, existing);
    const router = await queryOne('SELECT * FROM routers WHERE id=?', [routerId]);
    if (!router) throw new Error('Router tidak ditemukan.');
    if (!String(router.ip_address || '').trim())
      throw new Error('IP MikroTik router ini kosong. Isi dulu di menu Router lalu coba lagi.');
    const remotePort = Number(router.remote_port || DEFAULT_REMOTE_PORT);
    const portError = remotePortError(remotePort);
    if (portError)
      throw new Error(`Port remote router ini (${remotePort}) tidak aman dipakai. ${portError} Ubah di menu Router lalu coba lagi.`);
    lock.router = router; lock.remotePort = remotePort;
    // NAT SELALU dipasang: yang harus bisa menjangkau modem adalah
    // browser operator lewat IP MikroTik, bukan server GoBill —
    // server bisa reach modem langsung tidak membantu browser.
    const client = routerOS(router, 5000);
    if (!await client.connect()) throw new Error(`Gagal konek ke MikroTik ${router.ip_address}`);
    try { await ensureNat(client, remotePort, targetIP); }
    finally { client.disconnect(); }
    lock.natEnabled = true;
    if (locks.get(routerId) !== lock) throw new Error('Sesi remote dibatalkan.');
    lock.state = 'active';
    lock.since = Date.now();
    lock.hardDeadline = lock.since + LOCK_MAX_MS;
    extendLock(routerId, lock);
    const url = directUrl(router, remotePort);
    const oldWarning = oldNatDisableFailed
      ? ' PERINGATAN: rule NAT sesi sebelumnya gagal dimatikan; periksa rule BILLING-REMOTE di router.'
      : '';
    return {
      success: true,
      message: `Remote aktif: modem ${targetIP} dibuka langsung di ${url} Sesi 5 menit (klik Remote lagi untuk memperpanjang, maks 30 menit); rule NAT dimatikan otomatis saat selesai/kedaluwarsa. ${OPEN_PORT_WARNING}${oldWarning}`,
      port: remotePort, url, ip: targetIP, toPort: '80', router_id: routerId,
      expires_at: new Date(lock.expiresAt).toISOString(), nat: lock.natEnabled,
    };
  } catch (e) {
    // Lepas reservasi; bila NAT sempat diaktifkan, matikan lagi
    // (eksplisit, karena closeLock bisa saja sudah berjalan saat
    // release di tengah start sebelum NAT aktif).
    if (locks.get(routerId) === lock) locks.delete(routerId);
    if (lock.timer) clearTimeout(lock.timer);
    if (lock.natEnabled && lock.router) await tryDisableNat(lock.router);
    throw e;
  }
}

export async function releaseRemote(routerId: number, user: SessionUser) {
  sweepExpiredLocks(routerId);
  const lock = locks.get(routerId);
  if (lock && alive(lock) && lock.user !== user.username && user.role !== 'super_admin')
    return { success: false, locked: true, message: `Remote router ini sedang dipakai ${lock.user} sejak ${new Date(lock.since).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}. Hanya pemilik lock atau super_admin yang bisa melepasnya.` };
  if (lock) {
    const natOk = await closeLock(routerId, lock);
    if (!natOk)
      return { success: false, message: 'Lock dilepas, tetapi rule NAT BILLING-REMOTE gagal dimatikan di router dan mungkin masih aktif. Coba release lagi, atau matikan rule tersebut manual di MikroTik.' };
    return { success: true, message: 'Remote selesai. Lock dilepas dan rule NAT dimatikan.' };
  }
  // Tidak ada lock di memori (sudah kedaluwarsa / server restart):
  // tetap coba matikan rule NAT agar operator punya jalur bersih-bersih.
  const router = routerId ? await queryOne('SELECT * FROM routers WHERE id=?', [routerId]) : null;
  if (!router) return { success: false, message: 'Router tidak ditemukan.' };
  const natOk = await tryDisableNat(router);
  if (!natOk)
    return { success: false, message: 'Tidak ada sesi remote aktif, tetapi rule NAT BILLING-REMOTE gagal dimatikan (router tidak terjangkau?). Matikan manual di MikroTik bila masih aktif.' };
  return { success: true, message: 'Tidak ada sesi remote aktif. Rule NAT BILLING-REMOTE dipastikan mati.' };
}

// Hanya untuk test: paksa lock kedaluwarsa sekarang agar jalur
// timer -> closeLock -> NAT mati bisa dibuktikan tanpa menunggu.
export function __expireRemoteLockForTest(routerId: number) {
  const lock = locks.get(routerId);
  if (!lock) return false;
  lock.expiresAt = Date.now() - 1;
  scheduleExpiry(routerId, lock);
  return true;
}
