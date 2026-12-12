// @ts-nocheck
import fs from 'node:fs';
import path from 'node:path';
import { USE_R2, getFileR2, r2PublicUrl } from '@/lib/server/storage';
export const runtime = 'nodejs'; export const dynamic = 'force-dynamic';

// File lama di disk (/assets/img/<file>): bila R2 aktif & ada salinan R2, redirect ke sana.
// Selain itu file disk lokal lamadi-serve seperti sebelumnya (migrasi manual ke R2).
const MIME_MAP: Record<string, string> = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.gif': 'image/gif', '.webp': 'image/webp', '.svg': 'image/svg+xml',
};
export async function GET(_req: Request, ctx: { params: Promise<{ filename: string }> }) {
  const { filename } = await ctx.params;
  const name = String(filename || '');
  if (!/^[a-zA-Z0-9._-]+$/.test(name) || name.includes('..')) return new Response('Not Found', { status: 404 });
  const mime = MIME_MAP[path.extname(name).toLowerCase()] || 'application/octet-stream';
  // Coba R2 dulu (app/<file> untuk logo, rumah/<file> untuk foto rumah)
  if (USE_R2) {
    for (const prefix of ['app/', 'rumah/', '']) {
      const key = prefix + name;
      const got = await getFileR2(key);
      if (got) {
        const pub = r2PublicUrl(key);
        if (pub) return Response.redirect(pub, 302);
        return new Response(got.body, { headers: { 'Content-Type': got.contentType || mime, 'Cache-Control': 'public, max-age=31536000, immutable' } });
      }
    }
  }
  const dirs = [
    path.join(process.cwd(), 'data', 'uploads'),
    path.join(process.cwd(), 'public', 'assets', 'img'),
  ];
  for (const d of dirs) {
    try {
      const buf = fs.readFileSync(path.join(d, name));
      return new Response(buf, {
        headers: { 'Content-Type': mime, 'Cache-Control': 'public, max-age=31536000, immutable' },
      });
    } catch {}
  }
  return new Response('Not Found', { status: 404 });
}
