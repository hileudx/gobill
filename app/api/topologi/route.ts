import { NextRequest } from 'next/server';
import { queryExec } from '@/lib/server/db';
import { fail, ok, requireCap } from '@/lib/server/auth';

export async function POST(req: NextRequest) {
  const u = await requireCap(req,'topologi.manage'); if (u instanceof Response) return u;
  const b = await req.json().catch(()=>({} as any));
  const action = String(b.action || '');
  const id = Number(b.id || 0);
  if (action === 'delete') {
    await queryExec('DELETE FROM odp WHERE id=?',[id]);
    return ok('ODP dihapus.');
  }
  const name = String(b.nama_odp || '').trim();
  const coord = String(b.koordinat || '').trim();
  if (!name) return fail('Nama ODP wajib diisi.',400);
  let lat: number | null = null, lng: number | null = null;
  const match = coord.match(/^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/);
  if (match) {
    const a=Number(match[1]), o=Number(match[2]);
    if (a >= -90 && a <= 90 && o >= -180 && o <= 180) { lat=a; lng=o; }
  }
  try {
    if (action === 'edit' && id) {
      await queryExec('UPDATE odp SET nama_odp=?,koordinat=?,latitude=?,longitude=? WHERE id=?',[name,coord,lat,lng,id]);
      return ok(`ODP '${name}' diperbarui.`);
    }
    await queryExec('INSERT INTO odp (nama_odp,koordinat,latitude,longitude) VALUES (?,?,?,?)',[name,coord,lat,lng]);
    return ok(`ODP '${name}' ditambahkan.`);
  } catch(e:any) { return fail(`Gagal menyimpan ODP: ${e?.message || e}`,500); }
}
