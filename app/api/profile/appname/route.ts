// @ts-nocheck
import { NextResponse } from 'next/server';
import fs from 'node:fs';
import path from 'node:path';
import { initDb, getSetting, saveSetting } from '@/lib/server/db';
import { requireRole, isNextResponse } from '@/lib/server/auth';
export const runtime = 'nodejs'; export const dynamic = 'force-dynamic';

function extOf(mime: string) {
  return { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/gif': '.gif', 'image/webp': '.webp', 'image/svg+xml': '.svg' }[mime] || '';
}
const stripQ = (p: string) => String(p || '').split('?')[0];
const UPLOAD_DIR = () => path.join(process.cwd(), 'data', 'uploads');
const PUBLIC_DIR = () => path.join(process.cwd(), 'public', 'assets', 'img');
function unlinkPub(rel: string) {
  if (!rel) return;
  const base = path.basename(stripQ(rel));
  for (const d of [UPLOAD_DIR(), PUBLIC_DIR()]) { try { fs.unlinkSync(path.join(d, base)); } catch {} }
}

export async function POST(req: Request) {
  await initDb();
  const me = await requireRole('super_admin'); if (isNextResponse(me)) return me;

  // Client mengirim multipart FormData (ProfileForms.tsx); dukung juga JSON lama {logoData: base64}.
  let name = '', removeLogo = false, buf: Buffer | null = null, mime = '';
  const ct = req.headers.get('content-type') || '';
  if (ct.includes('multipart/form-data')) {
    const fd = await req.formData().catch(() => null);
    if (!fd) return NextResponse.json({ success: false, message: 'Data form tidak valid.' }, { status: 400 });
    name = String(fd.get('app_name') || '').trim().slice(0, 40);
    removeLogo = fd.get('remove_logo') === '1';
    const f: any = fd.get('logo');
    if (f && typeof f === 'object' && typeof f.arrayBuffer === 'function' && f.size > 0) {
      buf = Buffer.from(await f.arrayBuffer());
      mime = f.type || '';
      if (!mime && f.name) { const e = path.extname(f.name).toLowerCase(); mime = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.svg': 'image/svg+xml' }[e] || ''; }
    }
  } else {
    const b = await req.json().catch(() => ({}));
    name = String(b.app_name || '').trim().slice(0, 40);
    removeLogo = !!b.remove_logo;
    if (b.logoData) {
      const m = String(b.logoData).match(/^data:image\/(png|jpeg|gif|webp|svg\+xml);base64,(.+)$/);
      if (!m) return NextResponse.json({ success: false, message: 'Format logo tidak valid (PNG/JPG/GIF/WebP/SVG).' }, { status: 400 });
      buf = Buffer.from(m[2], 'base64');
      mime = 'image/' + m[1];
    }
  }

  if (!name) return NextResponse.json({ success: false, message: 'Nama aplikasi wajib diisi.' }, { status: 400 });
  await saveSetting('app_name', name);

  try {
    if (removeLogo) {
      unlinkPub(await getSetting('app_logo', '') || '');
      await saveSetting('app_logo', '');
      return NextResponse.json({ success: true, message: 'Logo dihapus dan nama aplikasi diperbarui.' });
    }
    if (buf) {
      const ext = extOf(mime);
      if (!ext) return NextResponse.json({ success: false, message: 'Format logo tidak valid (PNG/JPG/GIF/WebP/SVG).' }, { status: 400 });
      if (!buf.length || buf.length > 2 * 1024 * 1024) return NextResponse.json({ success: false, message: 'Ukuran logo maks 2 MB.' }, { status: 400 });
      const file = 'app-logo' + ext;
      fs.mkdirSync(UPLOAD_DIR(), { recursive: true });
      fs.writeFileSync(path.join(UPLOAD_DIR(), file), buf);
      // salinan di public/ hanya untuk mode dev (prod serve via route dinamis)
      try { fs.mkdirSync(PUBLIC_DIR(), { recursive: true }); fs.writeFileSync(path.join(PUBLIC_DIR(), file), buf); } catch {}
      const old = await getSetting('app_logo', '') || '';
      if (old && stripQ(old) !== '/assets/img/' + file) unlinkPub(old);
      // ?v= agar browser tidak menampilkan logo lama yang ter-cache di URL yang sama
      await saveSetting('app_logo', '/assets/img/' + file + '?v=' + Date.now());
    }
  } catch (e: any) { return NextResponse.json({ success: false, message: 'Gagal simpan logo: ' + e.message }, { status: 500 }); }
  return NextResponse.json({ success: true, message: 'Nama aplikasi & logo diperbarui.' });
}
