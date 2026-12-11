// @ts-nocheck
import fs from 'node:fs';
import path from 'node:path';
export const runtime = 'nodejs'; export const dynamic = 'force-dynamic';

// Logo hasil upload runtime disimpan di data/uploads/ — folder public/ tidak
// disajikan Next.js production untuk file baru, jadi serve lewat route ini.
const MIME_MAP: Record<string, string> = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.gif': 'image/gif', '.webp': 'image/webp', '.svg': 'image/svg+xml',
};
export async function GET(_req: Request, ctx: { params: Promise<{ filename: string }> }) {
  const { filename } = await ctx.params;
  const name = String(filename || '');
  if (!/^[a-zA-Z0-9._-]+$/.test(name) || name.includes('..')) return new Response('Not Found', { status: 404 });
  const mime = MIME_MAP[path.extname(name).toLowerCase()] || 'application/octet-stream';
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
