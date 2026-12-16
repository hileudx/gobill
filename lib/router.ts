// Alias kompatibel-Next untuk migrasi Vite: kode lama memanggil useRouter().push/replace.
// react-router-dom hanya menyediakan useNavigate(); di sini dibungkus sekali agar pemanggil
// tidak perlu diubah massal. File baru sebaiknya memakai useNavigate langsung.
import { useNavigate } from 'react-router-dom';

export function useRouter() {
  const nav = useNavigate() as any;
  nav.push = (p: string) => nav(p);
  nav.replace = (p: string) => nav(p, { replace: true });
  return nav;
}
