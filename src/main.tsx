import * as React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import './globals.css';
import { TooltipProvider } from '@/components/ui/tooltip';
import { Toaster } from '@/components/ui/sonner';
import { ThemeProvider } from '@/lib/theme';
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
import TenantsPage from './(main)/tenants/page';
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
  React.useEffect(() => {
    fetch('/api/me', { credentials: 'same-origin' })
      .then(async (r) => { const d = await r.json().catch(() => ({})); window.location.replace(d && d.success ? '/dashboard' : '/login'); })
      .catch(() => window.location.replace('/login'));
  }, []);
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
              <Route path="/tenants" element={<TenantsPage />} />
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
