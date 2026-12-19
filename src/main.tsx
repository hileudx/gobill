import * as React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import './globals.css';
import { TooltipProvider } from '@/components/ui/tooltip';
import { Toaster } from '@/components/ui/sonner';
import { ThemeProvider } from '@/lib/theme';
import { probeSession } from '@/lib/client/api';
import AuthLayout from './layouts/AuthLayout';
import MainLayout from './layouts/MainLayout';
import LoginPage from './(auth)/login/page';
import DashboardPage from './(main)/dashboard/page';
import CustomersPage from './(main)/customers/page';
import CustomerDetailPage from './(main)/customers/detail/page';
import RegisterCustomerPage from './(main)/customers/register/page';
import ImportCustomerPage from './(main)/customers/import/page';
import InvoicesPage from './(main)/invoices/page';
import MassInvoicesPage from './(main)/invoices/mass/page';
import PackagesPage from './(main)/packages/page';
import RoutersPage from './(main)/routers/page';
import OltsPage from './(main)/olt/page';
import UsersPage from './(main)/users/page';
import ProfilePage from './(main)/profile/page';
import TopologiPage from './(main)/topologi/page';
import ReminderPage from './(main)/reminder/page';
import UnmanagedPage from './(main)/unmanaged/page';
import CronPage from './(main)/cron/page';
import WaSettingsPage from './(main)/wa/settings/page';
import WaConnectPage from './(main)/wa/connect/page';
import WaTemplatesPage from './(main)/wa/templates/page';
import WaLogsPage from './(main)/wa/logs/page';

// ponytail: root "/" me-redirect ke /login (perilaku lama app/page.tsx memeriksa /api/me lalu replace.
// Di Vite tidak ada server page; MainLayout/LoginPage sudah menangani redirect berdasarkan sesi.)
function RootRedirect() {
  const [err, setErr] = React.useState('');
  const [retryKey, setRetryKey] = React.useState(0);
  React.useEffect(() => {
    let active = true;
    setErr('');
    probeSession().then((probe) => {
      if (!active) return;
      if (probe.status === 'authenticated') { window.location.replace('/dashboard'); return; }
      if (probe.status === 'unauthenticated') { window.location.replace('/login'); return; }
      setErr(probe.message || 'Server sibuk, silakan coba lagi.');
    });
    return () => { active = false; };
  }, [retryKey]);
  if (err) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 px-4 text-center text-sm text-muted-foreground">
        <p>{err}</p>
        <button className="rounded-md border px-3 py-1.5 text-foreground hover:bg-muted" onClick={() => setRetryKey((k) => k + 1)}>Coba lagi</button>
      </div>
    );
  }
  return <div className="flex min-h-screen items-center justify-center text-sm text-muted-foreground">Memuat…</div>;
}

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem storageKey="gobill-theme" disableTransitionOnChange>
      <TooltipProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/" element={<RootRedirect />} />
            <Route element={<AuthLayout />}>
              <Route path="/login" element={<LoginPage />} />
            </Route>
            <Route element={<MainLayout />}>
              <Route path="/dashboard" element={<DashboardPage />} />
              <Route path="/customers" element={<CustomersPage />} />
              <Route path="/customers/detail" element={<CustomerDetailPage />} />
              <Route path="/customers/register" element={<RegisterCustomerPage />} />
              <Route path="/customers/import" element={<ImportCustomerPage />} />
              <Route path="/invoices" element={<InvoicesPage />} />
              <Route path="/invoices/mass" element={<MassInvoicesPage />} />
              <Route path="/packages" element={<PackagesPage />} />
              <Route path="/routers" element={<RoutersPage />} />
              <Route path="/olt" element={<OltsPage />} />
              <Route path="/users" element={<UsersPage />} />
              <Route path="/profile" element={<ProfilePage />} />
              <Route path="/topologi" element={<TopologiPage />} />
              <Route path="/reminder" element={<ReminderPage />} />
              <Route path="/unmanaged" element={<UnmanagedPage />} />
              <Route path="/cron" element={<CronPage />} />
              <Route path="/wa/settings" element={<WaSettingsPage />} />
              <Route path="/wa/connect" element={<WaConnectPage />} />
              <Route path="/wa/templates" element={<WaTemplatesPage />} />
              <Route path="/wa/logs" element={<WaLogsPage />} />
            </Route>
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
        <Toaster richColors position="top-right" />
      </TooltipProvider>
    </ThemeProvider>
  </React.StrictMode>,
);
