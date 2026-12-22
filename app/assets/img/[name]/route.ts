import { NextRequest, NextResponse } from 'next/server';
import fs from 'node:fs/promises';
import path from 'node:path';

const types: Record<string, string> = { png:'image/png', jpg:'image/jpeg', jpeg:'image/jpeg', gif:'image/gif', webp:'image/webp' };

export async function GET(req: NextRequest, ctx: { params: Promise<{ name: string }> }) {
  const { name } = await ctx.params;
  if (!name || path.basename(name) !== name || name.includes('..')) return new NextResponse('Not found', { status:404 });
  const ext = path.extname(name).slice(1).toLowerCase();
  if (!types[ext]) return new NextResponse('Not found', { status:404 });
  const roots = [
    path.resolve(process.env.GOBILL_DATA_DIR || path.join(process.cwd(), 'data'), 'uploads'),
    path.resolve(process.cwd(), 'public', 'assets', 'img'),
  ];
  for (const root of roots) {
    try {
      const file = await fs.readFile(path.join(root, name));
      return new NextResponse(file, { headers: { 'Content-Type': types[ext], 'Cache-Control':'public, max-age=3600', 'X-Content-Type-Options':'nosniff' } });
    } catch {}
  }
  return new NextResponse('Not found', { status:404 });
}
