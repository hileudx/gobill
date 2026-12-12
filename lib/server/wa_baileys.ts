// @ts-nocheck
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import QRCode from 'qrcode';
import pino from 'pino';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const authDir = path.join(process.cwd(), 'data', 'wa_auth');
fs.mkdirSync(authDir, { recursive: true });

let sock = null;
let starting = false;
let currentQR = null;
let currentQRDataUrl = null;
let lastStatus = { connected: false, state: 'idle', message: 'Belum terhubung.', user: null, updatedAt: null };
let reconnectAttempts = 0;
let reconnectTimer = null;

function setStatus(patch) {
  lastStatus = { ...lastStatus, ...patch, updatedAt: new Date().toISOString() };
}

async function loadBaileys() {
  const mod = await import('@whiskeysockets/baileys');
  return mod;
}

export async function startBaileys() {
  reconnectAttempts = 0;
  if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
  if (starting) return { ok: true, message: 'Sedang memulai koneksi...' };
  if (sock && lastStatus.connected) return { ok: true, message: 'Sudah terhubung.' };
  starting = true;
  currentQR = null;
  currentQRDataUrl = null;
  setStatus({ state: 'starting', message: 'Memulai Baileys...' });

  try {
    const baileys = await loadBaileys();
    const makeWASocket = baileys.default;
    const { useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion, makeCacheableSignalKeyStore } = baileys;

    const { state, saveCreds } = await useMultiFileAuthState(authDir);
    let version;
    try {
      const v = await fetchLatestBaileysVersion();
      version = v.version;
    } catch {
      version = undefined;
    }

    sock = makeWASocket({
      version,
      auth: {
        creds: state.creds,
        keys: makeCacheableSignalKeyStore(state.keys, pino({ level: 'silent' })),
      },
      logger: pino({ level: 'silent' }),
      browser: ['GoBill', 'Chrome', '1.0.0'],
      syncFullHistory: false,
      markOnlineOnConnect: false,
    });

    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('connection.update', async (update) => {
      const { connection, lastDisconnect, qr } = update;
      if (qr) {
        currentQR = qr;
        try { currentQRDataUrl = await QRCode.toDataURL(qr, { margin: 1, width: 320 }); } catch { currentQRDataUrl = null; }
        setStatus({ connected: false, state: 'qr', message: 'Scan QR dengan WhatsApp.' });
      }
      if (connection === 'open') {
        reconnectAttempts = 0;
        currentQR = null;
        currentQRDataUrl = null;
        const user = sock?.user || null;
        setStatus({ connected: true, state: 'connected', message: 'WhatsApp terhubung.', user: user ? { id: user.id, name: user.name } : null });
        starting = false;
      }
      if (connection === 'close') {
        const statusCode = lastDisconnect?.error?.output?.statusCode;
        const loggedOut = statusCode === DisconnectReason.loggedOut;
        const reason = lastDisconnect?.error?.message || String(statusCode || 'unknown');
        sock = null;
        starting = false;
        currentQR = null;
        currentQRDataUrl = null;
        if (loggedOut) {
          setStatus({ connected: false, state: 'logged_out', message: 'Logout dari WhatsApp. Silakan scan QR ulang.', user: null });
          try { fs.rmSync(authDir, { recursive: true, force: true }); fs.mkdirSync(authDir, { recursive: true }); } catch {}
        } else {
          // Backoff eksponensial (3d -> 180d, maks 10x): reconnect agresif tiap 3 detik bisa membuat nomor dibatasi WhatsApp.
          reconnectAttempts++;
          if (reconnectAttempts > 10) {
            setStatus({ connected: false, state: 'disconnected', message: 'Koneksi terputus (' + reason + '). Gagal menyambung ulang 10x — klik "Hubungkan" manual.', user: null });
          } else {
            const delayMs = Math.min(3000 * Math.pow(2, reconnectAttempts - 1), 180000);
            setStatus({ connected: false, state: 'disconnected', message: 'Koneksi terputus (' + reason + '). Menyambung ulang dalam ' + Math.round(delayMs/1000) + ' dtk (percobaan ' + reconnectAttempts + '/10).', user: null });
            reconnectTimer = setTimeout(() => { reconnectTimer = null; startBaileys().catch(() => {}); }, delayMs);
          }
        }
      }
    });

    starting = false;
    return { ok: true, message: 'Baileys dimulai. Jika belum login, QR akan muncul.' };
  } catch (e) {
    starting = false;
    sock = null;
    setStatus({ connected: false, state: 'error', message: 'Gagal memulai Baileys: ' + (e.message || String(e)) });
    return { ok: false, message: lastStatus.message };
  }
}

export async function stopBaileys() {
  try { sock?.end?.(); } catch {}
  sock = null;
  starting = false;
  currentQR = null;
  currentQRDataUrl = null;
  setStatus({ connected: false, state: 'stopped', message: 'Gateway dihentikan.', user: null });
  return { ok: true };
}

export async function logoutBaileys() {
  try { await sock?.logout?.(); } catch {}
  try { sock?.end?.(); } catch {}
  sock = null;
  starting = false;
  currentQR = null;
  currentQRDataUrl = null;
  try { fs.rmSync(authDir, { recursive: true, force: true }); fs.mkdirSync(authDir, { recursive: true }); } catch {}
  setStatus({ connected: false, state: 'logged_out', message: 'Logout berhasil. Scan QR untuk menghubungkan ulang.', user: null });
  return { ok: true, message: lastStatus.message };
}

export function getBaileysStatus() {
  return {
    ...lastStatus,
    hasQR: !!currentQRDataUrl,
    starting,
  };
}

export function getBaileysQr() {
  return { qr: currentQR, dataUrl: currentQRDataUrl };
}

export function normalizeWaJid(target) {
  let d = String(target || '').replace(/\D+/g, '');
  if (d.startsWith('0')) d = '62' + d.slice(1);
  if (!d) return '';
  if (d.endsWith('@s.whatsapp.net')) return d;
  return d + '@s.whatsapp.net';
}

export async function sendBaileysMessage(target, message) {
  if (!sock || !lastStatus.connected) {
    return { ok: false, message: 'WhatsApp (Baileys) belum terhubung. Scan QR dulu.' };
  }
  const jid = normalizeWaJid(target);
  if (!jid || !message) return { ok: false, message: 'Nomor tujuan / pesan kosong.' };
  try {
    const result = await sock.sendMessage(jid, { text: String(message) });
    return { ok: true, message: 'Pesan terkirim.', result };
  } catch (e) {
    return { ok: false, message: e.message || String(e) };
  }
}
