// @ts-nocheck
import ImportForm from './ImportForm';
export const metadata = { title: 'Impor Pelanggan' };
export const dynamic = 'force-dynamic';
export default function ImportPage(){
  return (
    <div className="space-y-6">
      <div><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Pelanggan</p><h1 className="text-xl font-semibold sm:text-2xl">Impor Pelanggan</h1><p className="text-sm text-muted-foreground">Tempel data CSV — kolom: nama, whatsapp, alamat, pppoe_username, router, paket, status</p></div>
      <ImportForm />
    </div>
  );
}
