import { NextRequest } from 'next/server';
import { queryAll } from '@/lib/server/db';
import { json, requireCap } from '@/lib/server/auth';
import { getHotspotUserProfiles, getPppProfiles } from '@/lib/server/routeros';

export async function GET(req: NextRequest) {
  const u = await requireCap(req, 'packages.view');
  if (u instanceof Response) return u;
  const rows = await queryAll('SELECT id, nama_paket, harga, profile_mikrotik, tipe, durasi FROM packages ORDER BY nama_paket ASC, id DESC');
  // Profil dibaca langsung dari MikroTik; helper tidak melempar error,
  // kegagalan koneksi dilaporkan lewat field error/hotspotError untuk UI.
  const [ppp, hotspot] = await Promise.all([getPppProfiles(), getHotspotUserProfiles()]);
  return json({
    success: true,
    rows,
    profiles: ppp.profiles,
    source: ppp.source,
    error: ppp.error,
    hotspotProfiles: hotspot.profiles,
    hotspotSource: hotspot.source,
    hotspotError: hotspot.error,
  });
}
