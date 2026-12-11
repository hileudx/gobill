// @ts-nocheck
import { NextResponse } from 'next/server';
import { initDb, run } from '@/lib/server/db';
import { requireRole, isNextResponse } from '@/lib/server/auth';
export const runtime = 'nodejs'; export const dynamic = 'force-dynamic';
export async function POST(req: Request) {
  await initDb();
  const me = await requireRole('super_admin'); if (isNextResponse(me)) return me;
  const b = await req.json().catch(() => ({}));
  if (b.id) {
    await run('UPDATE packages SET nama_paket=?, harga=?, profile_mikrotik=? WHERE id=?', b.name, Number(b.price||0), b.mikrotik_profile||'default', Number(b.id));
    return NextResponse.json({ success:true, message:'Paket berhasil diubah.' });
  }
  await run('INSERT INTO packages (nama_paket, harga, profile_mikrotik) VALUES (?,?,?)', b.name, Number(b.price||0), b.mikrotik_profile||'default');
  return NextResponse.json({ success:true, message:'Paket berhasil ditambahkan.' });
}
