import { NextRequest } from 'next/server';
import { queryExec } from '@/lib/server/db';
import { fail, ok, requireCap } from '@/lib/server/auth';

export async function POST(req: NextRequest) {
  const u = await requireCap(req, 'packages.manage');
  if (u instanceof Response) return u;
  const b = await req.json().catch(() => ({} as any));
  const id = Number(b.id || 0);
  const nama = String(b.nama_paket || b.name || '').trim();
  const harga = Number(b.harga ?? b.price ?? 0);
  const profile = String(b.profile_mikrotik || b.mikrotik_profile || 'default').trim() || 'default';
  if (!nama) return fail('Nama paket wajib diisi.', 400);
  if (!Number.isFinite(harga) || harga < 0) return fail('Harga tidak valid (harus >= 0).', 400);
  try {
    if (id) {
      await queryExec('UPDATE packages SET nama_paket=?, harga=?, profile_mikrotik=? WHERE id=?', [nama, harga, profile, id]);
      return ok('Paket diperbarui.');
    }
    await queryExec('INSERT INTO packages (nama_paket, harga, profile_mikrotik) VALUES (?,?,?)', [nama, harga, profile]);
    return ok('Paket ditambahkan.');
  } catch (e) {
    console.error('packages POST', e);
    return fail('Gagal menyimpan paket.', 500);
  }
}
