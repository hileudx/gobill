// Refresh konten halaman tanpa reload total: MainLayout me-remount Outlet+AppShell,
// <Toaster/> di luar layout tidak unmount sehingga toast sukses tetap tampil.
export const REFRESH_EVENT = 'gobill:refresh';
export function refreshPage() { window.dispatchEvent(new Event(REFRESH_EVENT)); }
// ponytail: pengganti window.location.reload() lama yang membunuh toast; upgrade ke
// React Query/invalidasi per-query bila data halaman mulai live-update.
