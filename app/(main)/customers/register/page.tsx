// @ts-nocheck
import { initDb, q } from '@/lib/server/db';
import RegisterForm from './RegisterForm';
export const metadata = { title: 'Register Pelanggan' };
export const dynamic = 'force-dynamic';
export default async function RegisterPage(){
  await initDb();
  const packages = await q('SELECT * FROM packages ORDER BY nama_paket ASC');
  const routers = await q('SELECT * FROM routers ORDER BY lokasi_site ASC');
  return (
    <div className="space-y-6">
      <div><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Pelanggan</p><h1 className="text-xl font-semibold sm:text-2xl">Register Pelanggan</h1><p className="text-sm text-muted-foreground">Tambah pelanggan baru — username PPPoE kosong = dibuat otomatis.</p></div>
      <RegisterForm packages={packages} routers={routers} />
    </div>
  );
}
