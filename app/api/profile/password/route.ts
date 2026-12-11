// @ts-nocheck
import { NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { initDb, q1, run } from '@/lib/server/db';
import { requireUser, isNextResponse } from '@/lib/server/auth';
export const runtime = 'nodejs'; export const dynamic = 'force-dynamic';
export async function POST(req: Request) {
  await initDb();
  const me = await requireUser(); if (isNextResponse(me)) return me;
  const b = await req.json().catch(() => ({}));
  const user = await q1('SELECT * FROM users WHERE id = ?', me.id);
  if (!user) return NextResponse.json({ success:false, message:'User tidak ditemukan.' }, { status:401 });
  if (!b.old_password || !bcrypt.compareSync(String(b.old_password), user.password)) return NextResponse.json({ success:false, message:'Password lama tidak sesuai.' }, { status:400 });
  const np = String(b.new_password || '');
  if (np.length < 6) return NextResponse.json({ success:false, message:'Password baru minimal 6 karakter.' }, { status:400 });
  if (np !== String(b.confirm_password || '')) return NextResponse.json({ success:false, message:'Konfirmasi password baru tidak cocok.' }, { status:400 });
  await run('UPDATE users SET password=? WHERE id=?', bcrypt.hashSync(np, 10), user.id);
  return NextResponse.json({ success:true, message:'Password berhasil diperbarui.' });
}
