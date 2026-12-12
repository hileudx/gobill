// @ts-nocheck
import 'server-only';
import fs from 'node:fs';
import path from 'node:path';
import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';

// Penyimpanan file ke Cloudflare R2 (S3-compatible).
// Env: R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET, R2_PUBLIC_URL (opsional).
// shortcut: bila env R2 belum lengkap, fallback ke disk lokal data/uploads — isi env R2 untuk pindah penuh.
const ACCOUNT_ID = process.env.R2_ACCOUNT_ID || '';
const ACCESS_KEY_ID = process.env.R2_ACCESS_KEY_ID || '';
const SECRET_ACCESS_KEY = process.env.R2_SECRET_ACCESS_KEY || '';
const BUCKET = process.env.R2_BUCKET || '';
const PUBLIC_URL = String(process.env.R2_PUBLIC_URL || '').replace(/\/+$/, '');

export const USE_R2 = !!(ACCOUNT_ID && ACCESS_KEY_ID && SECRET_ACCESS_KEY && BUCKET);

let client: any = null;
function r2() {
  if (!client) {
    client = new S3Client({
      region: 'auto',
      endpoint: `https://${ACCOUNT_ID}.r2.cloudflarestorage.com`,
      credentials: { accessKeyId: ACCESS_KEY_ID, secretAccessKey: SECRET_ACCESS_KEY },
      forcePathStyle: false,
    });
  }
  return client;
}

export function r2PublicUrl(key: string): string | null {
  if (!PUBLIC_URL || !key) return null;
  return `${PUBLIC_URL}/${String(key).split('/').map(encodeURIComponent).join('/')}`;
}

// Upload buffer ke R2. key contoh: 'rumah/rumah-123-abcd.png', 'app/app-logo.png'
export async function putFileR2(key: string, body: Buffer | Uint8Array, contentType?: string): Promise<string> {
  const buf = Buffer.isBuffer(body) ? body : Buffer.from(body as any);
  await r2().send(new PutObjectCommand({ Bucket: BUCKET, Key: key, Body: buf, ContentType: contentType || 'application/octet-stream' }));
  return r2PublicUrl(key) || `/assets/img/${path.basename(key)}`;
}

export async function getFileR2(key: string): Promise<{ body: Buffer; contentType?: string } | null> {
  try {
    const out: any = await r2().send(new GetObjectCommand({ Bucket: BUCKET, Key: key }));
    if (!out?.Body) return null;
    const bytes = await out.Body.transformToByteArray();
    return { body: Buffer.from(bytes), contentType: out.ContentType || undefined };
  } catch { return null; }
}

export async function deleteFileR2(key: string): Promise<void> {
  if (!key) return;
  try { await r2().send(new DeleteObjectCommand({ Bucket: BUCKET, Key: key })); } catch {}
}

// --- Fallback disk lokal (dipakai bila R2 belum dikonfigurasi) ---
export function uploadDir() { return path.join(process.cwd(), 'data', 'uploads'); }
export function saveLocalUpload(baseName: string, buf: Buffer) {
  const dir = uploadDir(); fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, baseName), buf);
}
export function deleteLocalUpload(baseName: string) {
  const safe = path.basename(String(baseName || '').split('?')[0]);
  if (!safe) return;
  for (const d of [uploadDir(), path.join(process.cwd(), 'public', 'assets', 'img')]) { try { fs.unlinkSync(path.join(d, safe)); } catch {} }
}
// Simpan: R2 bila aktif, selain itu disk lokal. Return URL/key siap simpan ke DB.
export async function saveUpload(key: string, buf: Buffer, contentType?: string): Promise<string> {
  if (USE_R2) return putFileR2(key, buf, contentType);
  const base = path.basename(key);
  saveLocalUpload(base, buf);
  return '/assets/img/' + base;
}
export async function deleteUpload(ref: string): Promise<void> {
  const keyOrBase = keyFromRef(ref);
  if (USE_R2 && keyOrBase && !keyOrBase.startsWith('/assets/')) await deleteFileR2(keyOrBase);
  else deleteLocalUpload(keyOrBase || String(ref || ''));
}
// Ubah URL tersimpan (/assets/img/<file>, URL R2 publik, atau key) -> key R2 bila dari R2.
// Untuk URL /assets/img/<file> lama, return basename (file masih di disk lama).
export function keyFromRef(ref: string): string | null {
  const s = String(ref || '').split('?')[0].trim();
  if (!s) return null;
  if (PUBLIC_URL && s.startsWith(PUBLIC_URL + '/')) return decodeURIComponent(s.slice(PUBLIC_URL.length + 1));
  if (s.startsWith('/assets/img/')) return path.basename(s);
  if (/^https?:\/\//i.test(s)) {
    try { return decodeURIComponent(new URL(s).pathname.replace(/^\/+/, '')) || null; } catch { return null; }
  }
  return s.replace(/^\/+/, '') || null;
}
export function isR2Ref(ref: string): boolean {
  const s = String(ref || '');
  return USE_R2 && !!PUBLIC_URL && s.startsWith(PUBLIC_URL + '/');
}
