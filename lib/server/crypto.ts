// @ts-nocheck
import 'server-only';
import crypto from 'node:crypto';

const ENCRYPTION_KEY = crypto.createHash('sha256').update(process.env.SESSION_SECRET || 'gobill-forest-emerald-secret').digest();
// Secret lama (default legacy) agar password router terenkripsi lama tetap bisa dibaca setelah SESSION_SECRET diganti.
const LEGACY_KEY = crypto.createHash('sha256').update('gobill-forest-emerald-secret').digest();

export function encryptPassword(pt: string): string {
  if (!pt) return '';
  const iv = crypto.randomBytes(16);
  const c = crypto.createCipheriv('aes-256-gcm', ENCRYPTION_KEY, iv);
  let enc = c.update(pt, 'utf8', 'hex'); enc += c.final('hex');
  return iv.toString('hex') + ':' + c.getAuthTag().toString('hex') + ':' + enc;
}

export function decryptRouter<T extends Record<string, any>>(router: T | null | undefined): T | null | undefined {
  if (!router) return router;
  const pw = String((router as any).api_password || '');
  const parts = pw.split(':');
  if (parts.length === 3) {
    for (const key of [ENCRYPTION_KEY, LEGACY_KEY]) {
      try {
        const iv = Buffer.from(parts[0], 'hex');
        const tag = Buffer.from(parts[1], 'hex');
        const d = crypto.createDecipheriv('aes-256-gcm', key, iv);
        d.setAuthTag(tag);
        let dec = d.update(parts[2], 'hex', 'utf8'); dec += d.final('utf8');
        return { ...(router as any), api_password: dec };
      } catch {}
    }
    return router as any;
  }
  return router as any;
}
