import { NextRequest } from 'next/server';
import { queryExec } from '@/lib/server/db';
import { fail, ok, requireCap } from '@/lib/server/auth';
import { nowJakarta } from '@/lib/server/time';
export async function POST(req: NextRequest) {
  const u = await requireCap(req, 'olt.manage'); if (u instanceof Response) return u;
  const b = await req.json().catch(()=>({} as any));
  const id = Number(b.id||0);
  const nama = String(b.nama_olt || b.nama || '').trim();
  const lokasi = String(b.lokasi||'').trim();
  const url = String(b.url_remote || b.url || '').trim();
  if (!nama) return fail('Nama OLT wajib diisi.', 400);
  // URL remote hanya http/https (tolak javascript:/data: dll yang bisa
  // jadi XSS saat dibuka dari tombol Remote), tanpa userinfo/fragment.
  if (url) {
    let u: URL | null = null;
    try { u = new URL(url); } catch { u = null; }
    if (!u || (u.protocol !== 'http:' && u.protocol !== 'https:') || u.username || u.password || u.hash)
      return fail('URL remote OLT tidak valid (harus http/https).', 400);
  }
  try {
    if (id) {
      const res = await queryExec('UPDATE olts SET nama_olt=?, lokasi=?, url_remote=? WHERE id=?',[nama,lokasi,url,id]);
      if (!res.changes) return fail('OLT tidak ditemukan.', 404);
    }
    else await queryExec('INSERT INTO olts (nama_olt, lokasi, url_remote, created_at) VALUES (?,?,?,?)',[nama,lokasi,url,nowJakarta()]);
    return ok('OLT disimpan.');
  } catch(e){ console.error(e); return fail('Gagal menyimpan OLT.',500); }
}
