import crypto from 'node:crypto';
import { routerOS, rosTrap, type RouterOSClient } from './routeros';

// Alfabet voucher tanpa karakter ambigu (0/O, 1/I/L): 32 karakter.
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function randomCode(len: number): string {
  const n = Math.max(1, Math.min(32, Math.trunc(len) || 6));
  const bytes = crypto.randomBytes(n);
  let out = '';
  for (let i = 0; i < n; i++) out += ALPHABET[bytes[i] % ALPHABET.length];
  return out;
}

export function sanitizePrefix(raw: any): string {
  return String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
}

// Durasi format MikroTik, contoh: "30m", "12h", "1d", "1w2d", "1d12h30m".
export function isValidDurasi(s: string): boolean {
  const v = String(s || '').trim().toLowerCase();
  if (!v) return true;
  return /^(\d+w)?(\d+d)?(\d+h)?(\d+m)?(\d+s)?$/.test(v) && /\d/.test(v);
}

export function makeBatchId(): string {
  return 'HS' + Date.now().toString(36).toUpperCase() + randomCode(4);
}

export type VoucherUser = {
  username: string;
  password: string;
  profile: string;
  comment: string;
  limitUptime: string;
};

export async function pushHotspotUsers(
  routerRow: any,
  users: VoucherUser[],
): Promise<{ ok: VoucherUser[]; fail: Array<{ username: string; message: string }>; connected: boolean }> {
  const ok: VoucherUser[] = [];
  const fail: Array<{ username: string; message: string }> = [];
  const client = routerOS(routerRow, 8000);
  if (!await client.connect()) {
    return {
      ok,
      fail: users.map(u => ({ username: u.username, message: `Gagal konek ke MikroTik ${routerRow.ip_address}` })),
      connected: false,
    };
  }
  try {
    for (const u of users) {
      try {
        const existing = await client.comm('/ip/hotspot/user/print', { '?name': u.username }, ['?name']);
        if (existing.some(r => r.name === u.username)) {
          fail.push({ username: u.username, message: 'Username sudah ada di MikroTik' });
          continue;
        }
        const params: Record<string, string> = {
          name: u.username,
          password: u.password,
          profile: u.profile || 'default',
          comment: u.comment || '',
        };
        const keys = ['name', 'password', 'profile', 'comment'];
        if (u.limitUptime) { params['limit-uptime'] = u.limitUptime; keys.push('limit-uptime'); }
        const result = await client.comm('/ip/hotspot/user/add', params, keys);
        const error = rosTrap(result);
        if (error) fail.push({ username: u.username, message: error });
        else ok.push(u);
      } catch (e: any) {
        fail.push({ username: u.username, message: e?.message || String(e) });
      }
    }
  } finally {
    client.disconnect();
  }
  return { ok, fail, connected: true };
}

async function findHotspotUserId(client: RouterOSClient, username: string): Promise<string> {
  const rows = await client.comm('/ip/hotspot/user/print', { '?name': username }, ['?name']);
  const trap = rosTrap(rows);
  if (trap) throw new Error(trap);
  const found = rows.find(r => r.name === username);
  return found?.['.id'] ? String(found['.id']) : '';
}

export async function removeHotspotUser(routerRow: any, username: string): Promise<{ ok: boolean; message: string }> {
  const client = routerOS(routerRow, 8000);
  if (!await client.connect()) return { ok: false, message: `Gagal konek ke MikroTik ${routerRow.ip_address}` };
  try {
    const id = await findHotspotUserId(client, username);
    if (!id) return { ok: true, message: 'Voucher sudah tidak ada di MikroTik.' };
    const result = await client.talk(['/ip/hotspot/user/remove', `=.id=${id}`]);
    const error = rosTrap(result);
    return error ? { ok: false, message: error } : { ok: true, message: 'Voucher dihapus dari MikroTik.' };
  } catch (e: any) {
    return { ok: false, message: e?.message || String(e) };
  } finally {
    client.disconnect();
  }
}

export async function setHotspotUserDisabled(routerRow: any, username: string, disabled: boolean): Promise<{ ok: boolean; message: string }> {
  const client = routerOS(routerRow, 8000);
  if (!await client.connect()) return { ok: false, message: `Gagal konek ke MikroTik ${routerRow.ip_address}` };
  try {
    const id = await findHotspotUserId(client, username);
    if (!id) return { ok: false, message: 'Voucher tidak ditemukan di MikroTik.' };
    const result = await client.talk(['/ip/hotspot/user/set', `=.id=${id}`, `=disabled=${disabled ? 'yes' : 'no'}`]);
    const error = rosTrap(result);
    return error ? { ok: false, message: error } : { ok: true, message: disabled ? 'Voucher dinonaktifkan di MikroTik.' : 'Voucher diaktifkan lagi di MikroTik.' };
  } catch (e: any) {
    return { ok: false, message: e?.message || String(e) };
  } finally {
    client.disconnect();
  }
}
