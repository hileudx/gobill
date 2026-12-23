import { NextRequest } from 'next/server';
import { queryExec } from '@/lib/server/db';
import { fail, ok, requireCap } from '@/lib/server/auth';
import { isValidDurasi } from '@/lib/server/hotspot';

export async function POST(req: NextRequest) {
  const u = await requireCap(req, 'packages.manage');
  if (u instanceof Response) return u;
  const b = await req.json().catch(() => ({} as any));
  const id = Number(b.id || 0);
  const nama = String(b.nama_paket || b.name || '').trim();
  const harga = Number(b.harga ?? b.price ?? 0);
  const profile = String(b.profile_mikrotik || b.mikrotik_profile || 'default').trim() || 'default';
  const tipe = String(b.tipe || b.type || 'pppoe').toLowerCase() === 'hotspot' ? 'hotspot' : 'pppoe';
  const durasi = tipe === 'hotspot' ? String(b.durasi || '').trim().toLowerCase() : '';
  if (!nama) return fail('Nama paket wajib diisi.', 400);
  if (!Number.isFinite(harga) || harga < 0) return fail('Harga tidak valid (harus >= 0).', 400);
  if (!isValidDurasi(durasi)) return fail('Durasi hotspot tidak valid. Contoh format MikroTik: 12h, 1d, 30d.', 400);
  try {
    if (id) {
      await queryExec('UPDATE packages SET nama_paket=?, harga=?, profile_mikrotik=?, tipe=?, durasi=? WHERE id=?', [nama, harga, profile, tipe, durasi, id]);
      return ok('Paket diperbarui.');
    }
    await queryExec('INSERT INTO packages (nama_paket, harga, profile_mikrotik, tipe, durasi) VALUES (?,?,?,?,?)', [nama, harga, profile, tipe, durasi]);
    return ok('Paket ditambahkan.');
  } catch (e) {
    console.error('packages POST', e);
    return fail('Gagal menyimpan paket.', 500);
  }
}
