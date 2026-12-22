import { NextRequest } from 'next/server';
import { queryExec } from '@/lib/server/db';
import { fail, ok, requireCap } from '@/lib/server/auth';
export async function POST(req: NextRequest) {
  const u = await requireCap(req, 'olt.manage'); if (u instanceof Response) return u;
  const b = await req.json().catch(()=>({} as any));
  const id = Number(b.id||0);
  const nama = String(b.nama_olt || b.nama || '').trim();
  const lokasi = String(b.lokasi||'').trim();
  const url = String(b.url_remote || b.url || '').trim();
  if (!nama) return fail('Nama OLT wajib diisi.', 400);
  try {
    if (id) await queryExec('UPDATE olts SET nama_olt=?, lokasi=?, url_remote=? WHERE id=?',[nama,lokasi,url,id]);
    else await queryExec('INSERT INTO olts (nama_olt, lokasi, url_remote) VALUES (?,?,?)',[nama,lokasi,url]);
    return ok('OLT disimpan.');
  } catch(e){ console.error(e); return fail('Gagal menyimpan OLT.',500); }
}
