// @ts-nocheck
import 'server-only';
import { NextResponse } from 'next/server';
import { getCurrentUser, type SessionUser } from './session';

export async function requireUser(): Promise<SessionUser | NextResponse> {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ success: false, message: 'Session habis. Silakan login ulang.' }, { status: 401 });
  return user;
}
export async function requireRole(...roles: string[]): Promise<SessionUser | NextResponse> {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ success: false, message: 'Session habis. Silakan login ulang.' }, { status: 401 });
  if (!roles.includes(user.role)) return NextResponse.json({ success: false, message: 'Akses ditolak.' }, { status: 403 });
  return user;
}
export function isNextResponse(v: unknown): v is NextResponse { return v instanceof NextResponse; }
