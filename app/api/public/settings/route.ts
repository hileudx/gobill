// Alias kompatibilitas: implementasi tunggal ada di
// app/api/public-settings/route.ts (yang dipakai UI). Route ini hanya
// meneruskan agar pemanggil lama /api/public/settings tidak pecah.
export { GET } from '../../public-settings/route';
