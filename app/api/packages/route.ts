// @ts-nocheck
import { NextResponse } from 'next/server';
import { initDb, run } from '@/lib/server/db';
import { requireRole, isNextResponse } from '@/lib/server/auth';
export const runtime = 'nodejs'; export const dynamic = 'force-dynamic';
export async function POST(req: Request) {
  await initDb();
  const me = await requireRole('super_admin'); if (isNextResponse(me)) return me;
  const b = await req.json().catch(() => ({}));
  const name = String(b.name||'').trim();
  const price = Number(b.price||0);
  const profile = String(b.mikrotik_profile||'').trim() || 'default';
  if (!name) return NextResponse.json({ success:false, message:'Nama paket wajib diisi.' }, { status:400 });
  if (!Number.isFinite(price) || price < 0) return NextResponse.json({ success:false, message:'Harga tidak valid (harus >= 0).' }, { status:400 });
  if (b.id) {
    await run('UPDATE packages SET nama_paket=?, harga=?, profile_mikrotik=? WHERE id=?', name, price, profile, Number(b.id));
    return NextResponse.json({ success:true, message:'Paket berhasil diubah.' });
  }
  await run('INSERT INTO packages (nama_paket, harga, profile_mikrotik) VALUES (?,?,?)', name, price, profile);
  return NextResponse.json({ success:true, message:'Paket berhasil ditambahkan.' });
}
