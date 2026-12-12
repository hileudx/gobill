// @ts-nocheck
import 'server-only';
import { NextResponse } from 'next/server';
import { getCurrentUser, type SessionUser } from './session';
import { q1 } from './db';

async function freshUser(): Promise<SessionUser | null> {
  const u = await getCurrentUser();
  if (!u) return null;
  // Token stateless tidak bisa dicabut — validasi ulang ke DB agar user terhapus / role berubah langsung berlaku.
  const row = await q1('SELECT id, username, name, role FROM users WHERE id = ?', u.id).catch(() => null);
  if (!row || row.username !== u.username) return null;
  return { id: row.id, username: row.username, name: row.name, role: row.role };
}
export async function requireUser(): Promise<SessionUser | NextResponse> {
  const user = await freshUser();
  if (!user) return NextResponse.json({ success: false, message: 'Session habis. Silakan login ulang.' }, { status: 401 });
  return user;
}
export async function requireRole(...roles: string[]): Promise<SessionUser | NextResponse> {
  const user = await freshUser();
  if (!user) return NextResponse.json({ success: false, message: 'Session habis. Silakan login ulang.' }, { status: 401 });
  if (!roles.includes(user.role)) return NextResponse.json({ success: false, message: 'Akses ditolak.' }, { status: 403 });
  return user;
}
export function isNextResponse(v: unknown): v is NextResponse { return v instanceof NextResponse; }
