// @ts-nocheck
import { NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { initDb, q1, run } from '@/lib/server/db';
import { requireRole, isNextResponse } from '@/lib/server/auth';
export const runtime = 'nodejs'; export const dynamic = 'force-dynamic';
export async function POST(req: Request) {
  await initDb();
  const me = await requireRole('super_admin'); if (isNextResponse(me)) return me;
  const b = await req.json().catch(() => ({}));
  const username = String(b.username||'').trim(), name = String(b.name||'').trim(), role = String(b.role||'').trim(), password = String(b.password||'');
  if (!username || !name || !password) return NextResponse.json({ success:false, message:'Nama, username, dan password wajib diisi.' }, { status:400 });
  if (username.length < 3) return NextResponse.json({ success:false, message:'Username minimal 3 karakter.' }, { status:400 });
  if (password.length < 6) return NextResponse.json({ success:false, message:'Password minimal 6 karakter.' }, { status:400 });
  if (!['super_admin','teknisi'].includes(role)) return NextResponse.json({ success:false, message:'Role tidak valid.' }, { status:400 });
  if (await q1('SELECT id FROM users WHERE username=?', username)) return NextResponse.json({ success:false, message:'Username sudah digunakan.' }, { status:400 });
  await run('INSERT INTO users (username, password, name, role) VALUES (?,?,?,?)', username, bcrypt.hashSync(password,10), name, role);
  return NextResponse.json({ success:true, message:`User ${username} berhasil ditambahkan.` });
}
