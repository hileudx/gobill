// @ts-nocheck
import 'server-only';
// @ts-nocheck - ported from legacy Express server; types kept loose for DB rows
import { db, q, q1, run, getSetting, saveSetting } from './db';
import { rupiah, waNormalizePhone, waRender, waDefaultTpl, nowLocal, todayLocal, monthLocal } from './helpers';
import { RouterOSClient } from './routeros';
import { decryptRouter } from './crypto';

// --- MikroTik profiles ---
export async function getMikrotikPppProfiles() {
  const routers = await q('SELECT * FROM routers ORDER BY id DESC');
  const profiles = new Set();
  const sources = [];
  let lastError = null;
  for (const raw of routers) {
    const router = decryptRouter(raw);
    const api = new RouterOSClient({
      host: router.ip_address,
      port: router.api_port || 8728,
      user: router.api_username,
      password: router.api_password,
      timeout: 5000,
    });
    let ok = false;
    try { ok = await api.connect(); } catch (e) { lastError = e.message || String(e); }
    if (!ok) { api.disconnect(); continue; }
    try {
      const res = await api.comm('/ppp/profile/print');
      let added = 0;
      for (const row of res) {
        if (row && row.name && !row['!trap'] && !row['!fatal']) { profiles.add(String(row.name)); added++; }
      }
      if (added > 0) sources.push(router.lokasi_site || router.ip_address);
    } catch (e) {
      lastError = e.message || String(e);
    }
    api.disconnect();
  }
  if (profiles.size === 0 && routers.length === 0) lastError = 'Belum ada router yang dikonfigurasi.';
  return { profiles: Array.from(profiles).sort((a,b)=>a.localeCompare(b)), source: sources.join(', '), error: lastError, routerCount: routers.length };
}


// --- WhatsApp gateway ---
// Full GOWA: mode Baileys dihilangkan. Setting lama (wa_gateway_mode=baileys) diabaikan.
export async function waGatewayMode() {
  return 'gowa';
}
export async function waGowaBase() {
  return String(await getSetting('wa_api_url', '') || '').trim().replace(/\/+$/, '');
}
export async function waAuthHeader() {
  const token = String(await getSetting('wa_api_token', '') || '').trim();
  if (!token) return null;
  if (token.toLowerCase().startsWith('basic ')) return token;
  if (token.includes(':')) return 'Basic ' + Buffer.from(token).toString('base64');
  return 'Basic ' + token;
}
export async function waHeaders(isMultipart = false) {
  const h = {};
  if (!isMultipart) h['Content-Type'] = 'application/json';
  const auth = await waAuthHeader();
  if (auth) h['Authorization'] = auth;
  const dev = String(await getSetting('wa_device_id', '') || '').trim();
  if (dev) h['X-Device-Id'] = dev;
  return h;
}

export async function waSend(target, message, customerId = null, tipe = 'tagihan') {
  const enabled = String(await getSetting('wa_enabled', '0')) === '1';
  const mode = await waGatewayMode();
  const log = async (status, respon) => {
    try {
      await run(`INSERT INTO wa_logs (customer_id, tipe, target, pesan, status, respon) VALUES (?,?,?,?,?,?)`,
        customerId, tipe, target, message, status, String(respon).slice(0, 2000));
    } catch {}
  };

  if (!enabled) return { ok: false, skipped: true, message: 'WA gateway nonaktif.' };
  if (!target || !message) { await log('gagal', 'target/pesan kosong'); return { ok: false, skipped: false, message: 'Nomor tujuan / pesan kosong.' }; }

  void mode;
  const base = await waGowaBase();
  if (!base) { await log('gagal', 'base URL kosong'); return { ok: false, skipped: true, message: 'Base URL GOWA belum dikonfigurasi.' }; }
  try {
    const resp = await fetch(base + '/send/message', {
      method: 'POST',
      headers: await waHeaders(),
      body: JSON.stringify({ phone: target, message })
    });
    const text = await resp.text();
    let j; try { j = JSON.parse(text); } catch { j = null; }
    if (resp.ok && (!j || j.code === undefined || j.code === 200 || j.code === 'SUCCESS' || j.code === 'OK' || j.success === true)) {
      await log('terkirim', text);
      return { ok: true, skipped: false, message: 'Pesan terkirim.' };
    }
    const msg = (j && (j.message || j.error)) || text || ('HTTP ' + resp.status);
    await log('gagal', msg);
    return { ok: false, skipped: false, message: msg };
  } catch (e) {
    await log('gagal', e.message);
    return { ok: false, skipped: false, message: e.message };
  }
}

// Kirim gambar via GOWA POST /send/image (multipart: phone, caption, image_url). image_url harus URL publik.
export async function waSendImage(target, caption, imageUrl, customerId = null, tipe = 'kwitansi') {
  const enabled = String(await getSetting('wa_enabled', '0')) === '1';
  const log = async (status, respon) => {
    try {
      await run(`INSERT INTO wa_logs (customer_id, tipe, target, pesan, status, respon) VALUES (?,?,?,?,?,?)`,
        customerId, tipe, target, caption, status, String(respon).slice(0, 2000));
    } catch {}
  };
  if (!enabled) return { ok: false, skipped: true, message: 'WA gateway nonaktif.' };
  if (!target || !imageUrl) { await log('gagal', 'target/image kosong'); return { ok: false, skipped: false, message: 'Nomor tujuan / URL gambar kosong.' }; }
  const base = await waGowaBase();
  if (!base) { await log('gagal', 'base URL kosong'); return { ok: false, skipped: true, message: 'Base URL GOWA belum dikonfigurasi.' }; }
  try {
    const form = new FormData();
    form.append('phone', target);
    form.append('caption', String(caption || ''));
    form.append('image_url', imageUrl);
    const resp = await fetch(base + '/send/image', { method: 'POST', headers: await waHeaders(true), body: form });
    const text = await resp.text();
    let j; try { j = JSON.parse(text); } catch { j = null; }
    const codeStr = j && j.code !== undefined ? String(j.code).toUpperCase() : '';
    const ok = resp.ok && (!j || j.code === undefined || j.code === 200 || codeStr === 'SUCCESS' || codeStr === 'OK' || j.success === true);
    await log(ok ? 'terkirim' : 'gagal', text);
    return { ok, skipped: false, message: ok ? 'Gambar terkirim.' : ((j && (j.message || j.error)) || text || ('HTTP ' + resp.status)) };
  } catch (e) {
    await log('gagal', e.message);
    return { ok: false, skipped: false, message: e.message };
  }
}

export async function waGowaStatus() {
  const base = await waGowaBase();
  if (!base) return { ok: false, message: 'Base URL GOWA belum diisi.', data: {} };
  const deviceId = String(await getSetting('wa_device_id', '') || '').trim();
  try {
    // GOWA multi-device: /devices/{id}/status. GOWA lama: /app/status — coba device dulu bila Device ID terisi.
    const resp = deviceId
      ? await fetch(base + '/devices/' + encodeURIComponent(deviceId) + '/status', { headers: await waHeaders(true) })
      : await fetch(base + '/app/status', { headers: await waHeaders(true) });
    const text = await resp.text();
    let j; try { j = JSON.parse(text); } catch { j = {}; }
    const resData = (j && j.results) || {};
    const connected = !!(resData.is_connected && resData.is_logged_in);
    return { ok: resp.ok && connected, message: connected ? `GOWA terhubung (${resData.device_id || deviceId || 'default'}).` : `GOWA: ${j.message || 'tidak terhubung'}`, data: resData };
  } catch (e) {
    return { ok: false, message: 'Gagal konek GOWA: ' + e.message, data: {} };
  }
}

export async function waGatewayStatus() {
  const st = await waGowaStatus();
  return { ...st, mode: 'gowa' };
}

export async function waGowaQrLogin() {
  const base = await waGowaBase();
  if (!base) return { ok: false, message: 'Base URL GOWA belum diisi.' };
  const deviceId = String(await getSetting('wa_device_id', '') || '').trim();
  try {
    // GOWA multi-device: GET /devices/{id}/login. GOWA lama: /app/login.
    const resp = deviceId
      ? await fetch(base + '/devices/' + encodeURIComponent(deviceId) + '/login', { headers: await waHeaders() })
      : await fetch(base + '/app/login', { headers: await waHeaders() });
    const text = await resp.text();
    let j; try { j = JSON.parse(text); } catch { j = {}; }
    if (!resp.ok) {
      // Sudah login: GOWA balas 400 'you are already logged in' — anggap terhubung, bukan error QR.
      if (resp.status === 400 && /already logged in/i.test(String(j.message || text))) return { ok: true, alreadyLoggedIn: true, data: { device_id: deviceId } };
      return { ok: false, message: 'GOWA HTTP ' + resp.status + ': ' + (j.message || text.slice(0,200)) };
    }
    const results = j.results || {};
    const qrLink = results.qr_link || results.qrLink;
    if (!qrLink) return { ok: false, message: 'GOWA tidak mengembalikan qr_link.' };
    return { ok: true, data: { device_id: results.device_id || deviceId, qr_link: qrLink, qr_duration: results.qr_duration || 0 } };
  } catch (e) {
    return { ok: false, message: 'Gagal konek GOWA: ' + e.message };
  }
}


// --- Remote pelanggan ---
export const REMOTE_LOCK_TTL = 15 * 60 * 1000;
export const remoteLocks = new Map(); // routerId -> { user, pppoe, since }
export function remoteLockActive(routerId) {
  const l = remoteLocks.get(Number(routerId));
  if (!l) return null;
  if (Date.now() - l.since > REMOTE_LOCK_TTL) { remoteLocks.delete(Number(routerId)); return null; }
  return l;
}
export function formatRemoteSince(ts) { return new Date(ts).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }); }
export async function remoteNatForward({ router, username, targetIp }) {
  const tag = 'BILLING-REMOTE-' + username;
  const remotePort = Number(router.remote_port || 80);
  const scheme = remotePort === 443 ? 'https' : (remotePort === 22 ? 'ssh' : 'http');
  const api = new RouterOSClient({
    host: router.ip_address, port: router.api_port || 8728,
    user: router.api_username, password: router.api_password, timeout: 8000,
  });
  const ok = await api.connect();
  if (!ok) { api.disconnect(); throw new Error('Gagal konek ke MikroTik ' + router.ip_address); }
  try {
    // Satu port remote hanya bisa diteruskan ke satu modem: bersihkan rule remote lama di router ini dulu.
    const all = await api.comm('/ip/firewall/nat/print', { '?chain': 'dstnat' });
    for (const r of all) {
      if (r && String(r.comment || '').startsWith('BILLING-REMOTE-') && r['.id']) {
        try { await api.comm('/ip/firewall/nat/remove', { numbers: r['.id'] }); } catch {}
      }
    }
    const resp = await api.comm('/ip/firewall/nat/add', {
      chain: 'dstnat', action: 'dst-nat', protocol: 'tcp',
      'dst-port': String(remotePort), 'to-addresses': targetIp, 'to-ports': '80', comment: tag,
    });
    const bad = resp.find(r => r && (r['!trap'] || r['!fatal']));
    if (bad) throw new Error(bad.message || 'ditolak router');
    return { port: remotePort, url: scheme + '://' + router.ip_address + ':' + remotePort, toPort: '80' };
  } finally {
    api.disconnect();
  }
}
export async function cleanupRemoteRulesOnRouter(router) {
  const api = new RouterOSClient({ host: router.ip_address, port: router.api_port || 8728, user: router.api_username, password: router.api_password, timeout: 8000 });
  let ok = false;
  try { ok = await api.connect(); } catch {}
  if (!ok) { api.disconnect(); return null; }
  let removed = 0;
  try {
    const rules = await api.comm('/ip/firewall/nat/print', { '?chain': 'dstnat' });
    for (const r of rules) {
      if (r && String(r.comment || '').startsWith('BILLING-REMOTE-') && r['.id']) {
        try { await api.comm('/ip/firewall/nat/remove', { numbers: r['.id'] }); removed++; } catch {}
      }
    }
  } catch { api.disconnect(); return null; }
  api.disconnect();
  return removed;
}
export async function cleanupRemoteRulesInternal() {
  const routers = await q('SELECT * FROM routers ORDER BY id ASC');
  let removed = 0, failedRouters = 0;
  for (const raw of routers) {
    const n = await cleanupRemoteRulesOnRouter(decryptRouter(raw));
    if (n === null) failedRouters++; else removed += n;
  }
  return { success: true, message: `Cleanup remote: ${removed} rule dihapus${failedRouters ? `, ${failedRouters} router gagal dijangkau` : ''}.`, removed };
}

// --- Jobs (manual via tombol UI) ---
export async function processWaQueueInternal(opts = {}) {
  const force = !!opts.force;
  const enabled = String(await getSetting('wa_enabled','0')) === '1';
  if (!enabled) return { success:false, message:'WA gateway nonaktif.', sent:0, failed:0, skipped:true };
  // check window
  const now = new Date();
  const hhmm = String(now.getHours()).padStart(2,'0') + ':' + String(now.getMinutes()).padStart(2,'0');
  const mulai = String(await getSetting('wa_jam_mulai','07:00'));
  const selesai = String(await getSetting('wa_jam_selesai','21:00'));
  if (!force && (hhmm < mulai || hhmm > selesai)) return { success:false, message:`Di luar jam kirim (${mulai}-${selesai}).`, sent:0, failed:0, skipped:true };

  const max = Math.max(1, Number(await getSetting('wa_max_per_run','20')));
  const cfg = { delay: Math.max(0, Number(await getSetting('wa_delay_detik','15'))), jitter: Math.max(0, Number(await getSetting('wa_jitter_detik','10'))) };
  const items = await q("SELECT * FROM wa_queue WHERE status='pending' AND (scheduled_at IS NULL OR datetime(scheduled_at) <= datetime('now','localtime')) ORDER BY id ASC LIMIT ?", max);
  let sent = 0, failed = 0;
  for (const it of items) {
    const r = await waSend(it.target, it.pesan, it.customer_id, it.tipe);
    if (r.ok) { await run("UPDATE wa_queue SET status='sent', sent_at=datetime('now','localtime'), respon=? WHERE id=?", 'OK', it.id); sent++; }
    else {
      const att = Number(it.attempts||0) + 1;
      if (att >= 3) { await run("UPDATE wa_queue SET status='failed', attempts=?, respon=? WHERE id=?", att, String(r.message).slice(0,500), it.id); failed++; }
      else { await run("UPDATE wa_queue SET attempts=?, scheduled_at=datetime('now','localtime','+15 minutes'), respon=? WHERE id=?", att, String(r.message).slice(0,500), it.id); }
    }
    // small delay between messages
    const delay = cfg.delay;
    const jitter = cfg.jitter;
    const waitMs = (delay + Math.floor(Math.random() * (jitter + 1))) * 1000;
    if (waitMs > 0) await new Promise(rp => setTimeout(rp, Math.min(waitMs, 120000)));
  }
  return { success:true, message:`WA: ${sent} terkirim, ${failed} gagal permanen.`, sent, failed, processed: items.length };
}

export async function runReminderJobInternal(hari, periode) {
  hari = Math.max(0, Math.min(60, Number(hari ?? 0)));
  let sql = `SELECT i.nomor_tagihan, i.periode_bulan, i.total_tagihan, i.batas_bayar, i.customer_id,
        c.nama_pelanggan, c.whatsapp
    FROM invoices i JOIN customers c ON c.id = i.customer_id
    WHERE i.status NOT IN ('paid','lunas') AND date(i.batas_bayar) = date('now','localtime', '+' || ? || ' day')`;
  const params = [hari];
  if (/^\d{4}-\d{2}$/.test(periode || '')) { sql += ' AND i.periode_bulan = ?'; params.push(periode); }
  sql += ' ORDER BY c.nama_pelanggan';
  const rows = await q(sql, ...params);
  const tpl = await getSetting('wa_tpl_reminder','') || waDefaultTpl('wa_tpl_reminder');
  let queued = 0, skipNoWa = 0, skipDup = 0;
  for (const inv of rows) {
    const target = waNormalizePhone(inv.whatsapp || '');
    if (!target) { skipNoWa++; continue; }
    const dup = await q1(`SELECT 1 as x FROM wa_queue WHERE status='pending' AND customer_id=? AND pesan LIKE ? LIMIT 1`, inv.customer_id, '%'+inv.nomor_tagihan+'%');
    if (dup) { skipDup++; continue; }
    await run(`INSERT INTO wa_queue (customer_id, tipe, target, pesan, status) VALUES (?,?,?,?, 'pending')`,
      inv.customer_id, 'reminder', target, await waRender(tpl, {
        nama: inv.nama_pelanggan, periode: inv.periode_bulan, nominal: rupiah(inv.total_tagihan), nomor: inv.nomor_tagihan, jatuh_tempo: inv.batas_bayar
      }));
    queued++;
  }
  const label = hari === 0 ? 'hari ini' : (hari === 1 ? 'besok' : `H-${hari}`);
  return { success:true, message:`Reminder ${label}: ${queued} antrean baru, ${skipDup} duplikat, ${skipNoWa} tanpa WA.`, queued, skipDup, skipNoWa };
}

// ---------- SINKRON KONEKSI (dipanggil job cron sync_koneksi) ----------
// GET /ppp/active/print langsung ke tiap router MikroTik, update status_koneksi+ip di DB.
// Dipanggil oleh job cron `sync_koneksi`; halaman hanya membaca status_koneksi terakhir dari DB.
export async function syncCustomerConnectionsInternal() {
  const routers = await q('SELECT * FROM routers ORDER BY id ASC');
  let online = 0, offline = 0, failedRouters = 0;
  const nowStr = new Date().toLocaleString('sv-SE', { hour12: false });
  for (const raw of routers) {
    const router = decryptRouter(raw);
    const customers = await q('SELECT id, pppoe_username FROM customers WHERE router_id=?', router.id);
    if (!customers.length) continue;
    const api = new RouterOSClient({ host: router.ip_address, port: router.api_port || 8728, user: router.api_username, password: router.api_password, timeout: 8000 });
    let ok = false;
    try { ok = await api.connect(); } catch {}
    if (!ok) { failedRouters++; api.disconnect(); continue; }
    try {
      const active = await api.comm('/ppp/active/print');
      const byName = new Map();
      for (const row of active) if (row && row.name && row.address) byName.set(row.name, row.address);
      // Satu UPDATE per kelompok (bukan per pelanggan): online via CASE, sisanya offline. Router gagal di atas sudah 'continue', jadi offline di sini benar-benar dari router yang terjangkau.
      const onlineIds = [], offlineIds = [], ipVals = [], seenVals = [];
      for (const c of customers) {
        const ip = byName.get(c.pppoe_username);
        if (ip) { onlineIds.push(c.id); ipVals.push(ip); seenVals.push(nowStr); online++; }
        else { offlineIds.push(c.id); offline++; }
      }
      if (onlineIds.length) {
        const ph = onlineIds.map(() => '?').join(',');
        const caseIp = onlineIds.map((_, i) => `WHEN ? THEN ?`).join(' ');
        const caseSeen = onlineIds.map(() => `WHEN ? THEN ?`).join(' ');
        await run(`UPDATE customers SET status_koneksi='online', ip=CASE id ${caseIp} END, last_seen=CASE id ${caseSeen} END WHERE id IN (${ph})`,
          ...onlineIds.flatMap((id, i) => [id, ipVals[i]]), ...onlineIds.flatMap((id, i) => [id, seenVals[i]]), ...onlineIds);
      }
      if (offlineIds.length) {
        const ph = offlineIds.map(() => '?').join(',');
        await run(`UPDATE customers SET status_koneksi='offline' WHERE id IN (${ph})`, ...offlineIds);
      }
    } catch { failedRouters++; }
    api.disconnect();
  }
  return { success: true, message: `Sinkron koneksi: ${online} online, ${offline} offline${failedRouters ? `, ${failedRouters} router gagal dijangkau` : ''}.`, online, offline };
}

export async function autoIsolirInternal() {
  const rows = await q(`SELECT i.customer_id, c.pppoe_username, c.router_id
    FROM invoices i JOIN customers c ON c.id = i.customer_id
    WHERE i.status = 'unpaid' AND date(i.batas_bayar) < date('now','localtime') AND c.status = 'aktif'
    GROUP BY i.customer_id`);
  let isolated = 0, secretOk = 0, secretFail = 0, noRouter = 0;
  const byRouter = new Map();
  for (const r of rows) {
    if (!byRouter.has(r.router_id)) byRouter.set(r.router_id, []);
    byRouter.get(r.router_id).push(r);
  }
  for (const [routerId, list] of byRouter) {
    // DB ditandai 'isolir' HANYA untuk pelanggan yang secret-nya berhasil dimatikan di router.
    // Yang gagal (router down/ditolak) statusnya tetap 'aktif' -> masuk lagi ke run cron berikutnya (retry alami),
    // alih-alih hilang permanen dari antrean padahal di router masih bisa internet.
    const router = routerId ? decryptRouter(await q1('SELECT * FROM routers WHERE id=?', routerId)) : null;
    if (!router) { noRouter += list.length; continue; }
    const api = new RouterOSClient({ host: router.ip_address, port: router.api_port || 8728, user: router.api_username, password: router.api_password, timeout: 8000 });
    let ok = false;
    try { ok = await api.connect(); } catch {}
    if (!ok) { secretFail += list.length; api.disconnect(); continue; }
    for (const c of list) {
      try {
        const resp = await api.comm('/ppp/secret/set', { numbers: c.pppoe_username, disabled: 'yes' });
        const bad = resp.find(r => r && (r['!trap'] || r['!fatal']));
        if (bad) throw new Error(bad.message || 'ditolak router');
        try {
          const act = await api.comm('/ppp/active/print', { '?name': c.pppoe_username });
          for (const a of act) {
            if (a && a.name === c.pppoe_username && a['.id']) {
              try { await api.comm('/ppp/active/remove', { numbers: a['.id'] }); } catch {}
            }
          }
        } catch {}
        await run("UPDATE customers SET status='isolir' WHERE id=?", c.customer_id);
        secretOk++; isolated++;
      } catch { secretFail++; }
    }
    api.disconnect();
  }
  return { success: true, message: `Auto isolir: ${isolated} pelanggan diisolir (${secretOk} secret dimatikan di router, ${noRouter} tanpa router, ${secretFail} gagal di router - dicoba lagi run berikutnya).`, isolated };
}

// ---------- CRON / SCHEDULER (Node built-in timer) ----------
export const cronState = { startedAt: null, timer: null, running: {}, last: {} };

export function cronJobDefs() {
  return [
    {
      key: 'wa_queue',
      name: 'Proses Antrian WA',
      desc: 'Mengirim pesan WA yang masih pending di antrean (mengikuti jam kirim & batas per run).',
      defaultEnabled: false,
      defaultInterval: 5, // minutes
      run: async () => processWaQueueInternal(),
    },
    {
      key: 'reminder_h1',
      name: 'Reminder Tagihan H-1',
      desc: 'Masukkan reminder WA untuk tagihan yang jatuh tempo besok ke antrean.',
      defaultEnabled: false,
      defaultInterval: 1440,
      run: async () => runReminderJobInternal(1),
    },
    {
      key: 'reminder_h0',
      name: 'Reminder Tagihan Hari Ini (H-0)',
      desc: 'Masukkan reminder WA untuk tagihan yang jatuh tempo hari ini ke antrean.',
      defaultEnabled: false,
      defaultInterval: 1440,
      run: async () => runReminderJobInternal(0),
    },
    {
      key: 'sync_koneksi',
      name: 'Update Koneksi Pelanggan',
      desc: 'Sinkronkan status online/offline, IP, dan last seen pelanggan dari /ppp/active di semua router.',
      defaultEnabled: true,
      defaultInterval: 5,
      run: async () => syncCustomerConnectionsInternal(),
    },
    {
      key: 'auto_isolir',
      name: 'Auto Isolir Tunggakan',
      desc: 'Isolir pelanggan aktif yang punya tagihan unpaid lewat jatuh tempo: status DB isolir + secret PPPoE dimatikan & sesi diputus di MikroTik.',
      defaultEnabled: false,
      defaultInterval: 1440,
      run: async () => autoIsolirInternal(),
    },
    {
      key: 'remote_cleanup',
      name: 'Bersihkan Rule Remote (NAT)',
      desc: 'Hapus semua rule NAT BILLING-REMOTE-* di semua router (aman dijalankan harian).',
      defaultEnabled: false,
      defaultInterval: 1440,
      run: async () => cleanupRemoteRulesInternal(),
    },
  ];
}

export async function cronGetConfig(key, def) {
  const enabled = String(await getSetting(`cron_${key}_enabled`, def.defaultEnabled ? '1' : '0')) === '1';
  const intervalMin = Math.max(1, Number(await getSetting(`cron_${key}_interval_min`, String(def.defaultInterval)) || def.defaultInterval));
  const lastRun = await getSetting(`cron_${key}_last_run`, '') || '';
  const lastResult = await getSetting(`cron_${key}_last_result`, '') || '';
  const lastStatus = await getSetting(`cron_${key}_last_status`, '') || '';
  return { enabled, intervalMin, lastRun, lastResult, lastStatus };
}

export async function cronSetLast(key, status, result) {
  await saveSetting(`cron_${key}_last_run`, nowLocal());
  await saveSetting(`cron_${key}_last_status`, status);
  await saveSetting(`cron_${key}_last_result`, String(result || '').slice(0, 500));
}

export async function cronRunJob(key, opts = {}) {
  const def = cronJobDefs().find(j => j.key === key);
  if (!def) return { success:false, message:'Job tidak ditemukan.' };
  if (cronState.running[key]) return { success:false, message:'Job sedang berjalan.' };
  cronState.running[key] = true;
  try {
    const result = await def.run(opts);
    await cronSetLast(key, result.success ? 'ok' : (result.skipped ? 'skip' : 'error'), result.message || JSON.stringify(result));
    cronState.last[key] = { at: nowLocal(), ...result };
    return result;
  } catch (e) {
    const msg = 'Error: ' + (e.message || String(e));
    await cronSetLast(key, 'error', msg);
    cronState.last[key] = { at: nowLocal(), success:false, message: msg };
    return { success:false, message: msg };
  } finally {
    cronState.running[key] = false;
  }
}

export async function cronTick() {
  for (const def of cronJobDefs()) {
    const cfg = await cronGetConfig(def.key, def);
    if (!cfg.enabled) continue;
    if (cronState.running[def.key]) continue;
    const lastRunMs = cfg.lastRun ? Date.parse(cfg.lastRun.replace(' ', 'T')) : 0;
    const dueMs = (lastRunMs || 0) + (cfg.intervalMin * 60 * 1000);
    if (Date.now() < dueMs) continue;
    // run in background (no await blocking other jobs)
    cronRunJob(def.key).then(r => {
      console.log(`[CRON] ${def.key}: ${r.message || r.success}`);
    }).catch(e => console.error(`[CRON] ${def.key} error:`, e.message));
  }
}

export function startCronScheduler() {
  if (cronState.timer) return;
  cronState.startedAt = nowLocal();
  // tick every 30 seconds
  cronState.timer = setInterval(() => { cronTick().catch(e => console.error('[CRON] tick error:', e.message)); }, 30 * 1000);
  // initial tick after short delay
  setTimeout(() => { cronTick().catch(() => {}); }, 5000);
  console.log('[CRON] Scheduler aktif (cek tiap 30 detik).');
}

// ---------- CRON PAGE ----------
