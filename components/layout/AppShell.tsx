"use client";
// Shell aplikasi shadcn: SidebarProvider + AppSidebar + SidebarInset(AppHeader + konten).
import * as React from 'react';
import { toast } from 'sonner';
import { apiFetch } from '@/lib/client/api';
import { SidebarInset, SidebarProvider } from '@/components/ui/sidebar';
import AppHeader from '@/components/layout/app-header';
import AppSidebar from '@/components/layout/app-sidebar';

export default function AppShell({ user, appName, appLogo, children }: any) {
  const [loggingOut, setLoggingOut] = React.useState(false);
  async function logout() {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      const res = await apiFetch('/api/auth/logout', { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.success === false) {
        toast.error(data.message || 'Gagal logout. Silakan coba lagi.');
        return;
      }
      toast.success('Logout berhasil. Semua sesi akun ini telah dikeluarkan.');
      window.location.replace('/login');
    } catch {
      toast.error('Tidak dapat menghubungi server. Gagal logout.');
    } finally {
      setLoggingOut(false);
    }
  }
  return (
    <SidebarProvider>
      <AppSidebar user={user} appName={appName} appLogo={appLogo} />
      <SidebarInset>
        <AppHeader user={user} appName={appName} appLogo={appLogo} loggingOut={loggingOut} onLogout={logout} />
        <main className="min-w-0 flex-1 p-4 mx-auto w-full max-w-(--breakpoint-2xl) md:p-6">
          {children}
        </main>
        <footer className="border-t px-4 py-3 text-xs text-muted-foreground md:px-6">
          © {new Date().getFullYear()} {appName}
        </footer>
      </SidebarInset>
    </SidebarProvider>
  );
}
