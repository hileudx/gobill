// @ts-nocheck
import { NextResponse } from 'next/server';
import { initDb, run } from '@/lib/server/db';
import { requireRole, isNextResponse } from '@/lib/server/auth';
export const runtime = 'nodejs'; export const dynamic = 'force-dynamic';
function parseLatLng(s: any) {
  const str = String(s||'').trim();
  if (!str) return [null,null];
  const m = str.match(/(-?\d{1,3}(?:\.\d+)?)\s*[, ]\s*(-?\d{1,3}(?:\.\d+)?)/);
  if (m) { const lat=parseFloat(m[1]), lng=parseFloat(m[2]); if (lat>=-90&&lat<=90&&lng>=-180&&lng<=180) return [lat,lng]; }
  return [null,null];
}
export async function POST(req: Request) {
  await initDb();
  const me = await requireRole('super_admin','teknisi'); if (isNextResponse(me)) return me;
  const b = await req.json().catch(() => ({}));
  const action = b.action||'';
  if (action === 'delete') { await run('DELETE FROM odp WHERE id=?', Number(b.id||0)); return NextResponse.json({ success:true, message:'ODP dihapus.' }); }
  const nama = String(b.nama_odp||'').trim(), koordinat = String(b.koordinat||'').trim();
  if (!nama) return NextResponse.json({ success:false, message:'Nama ODP wajib diisi.' }, { status:400 });
  const [lat,lng] = parseLatLng(koordinat);
  if (action === 'edit') { await run('UPDATE odp SET nama_odp=?, koordinat=?, latitude=?, longitude=? WHERE id=?', nama, koordinat||null, lat, lng, Number(b.id||0)); return NextResponse.json({ success:true, message:`ODP '${nama}' diperbarui.` }); }
  await run('INSERT INTO odp (nama_odp, koordinat, latitude, longitude) VALUES (?,?,?,?)', nama, koordinat||null, lat, lng);
  return NextResponse.json({ success:true, message:`ODP '${nama}' ditambahkan.` });
}
