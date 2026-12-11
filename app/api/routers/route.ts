// @ts-nocheck
import { NextResponse } from 'next/server';
import { initDb, run } from '@/lib/server/db';
import { requireRole, isNextResponse } from '@/lib/server/auth';
import { encryptPassword } from '@/lib/server/crypto';
export const runtime = 'nodejs'; export const dynamic = 'force-dynamic';
export async function POST(req: Request) {
  await initDb();
  const me = await requireRole('super_admin'); if (isNextResponse(me)) return me;
  const b = await req.json().catch(() => ({}));
  const remotePort = Math.min(65535, Math.max(1, Number(b.remote_port)||22));
  if (b.id) {
    if ((b.password||'').trim() !== '') {
      await run(`UPDATE routers SET lokasi_site=?, ip_address=?, api_username=?, api_password=?, api_port=?, remote_port=? WHERE id=?`, b.name, b.ip, b.username, encryptPassword(b.password), Number(b.port||8728), remotePort, Number(b.id));
    } else {
      await run(`UPDATE routers SET lokasi_site=?, ip_address=?, api_username=?, api_port=?, remote_port=? WHERE id=?`, b.name, b.ip, b.username, Number(b.port||8728), remotePort, Number(b.id));
    }
    return NextResponse.json({ success:true, message:'Router berhasil diubah.' });
  }
  await run(`INSERT INTO routers (lokasi_site, ip_address, api_username, api_password, api_port, remote_port, status) VALUES (?,?,?,?,?,?, 'unknown')`,
    b.name, b.ip, b.username, encryptPassword(b.password||''), Number(b.port||8728), remotePort);
  return NextResponse.json({ success:true, message:'Router berhasil ditambahkan.' });
}
