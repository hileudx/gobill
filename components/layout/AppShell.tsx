"use client";
// @ts-nocheck
import * as React from 'react';
import { Link } from '@/lib/router';
import { useLocation, useSearchParams } from '@/lib/router';
import { toast } from 'sonner';
import { apiFetch } from '@/lib/client/api';
import {
  Sidebar, SidebarContent, SidebarGroup, SidebarGroupContent, SidebarHeader,
  SidebarInset, SidebarMenu, SidebarMenuButton, SidebarMenuItem, SidebarMenuBadge,
  SidebarProvider, SidebarSeparator, SidebarTrigger, useSidebar,
} from '@/components/ui/sidebar';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Gauge, UserPlus, UserCheck, UserX, Upload, EyeOff, Cable, Receipt, CircleCheck, TriangleAlert, Banknote, Network, Package, Users, MapPin, Settings, QrCode, FileText, ScrollText, Clock, LogOut, KeyRound, ChevronDown } from 'lucide-react';

const ALL_PERMS = ['dashboard','customers.view','customers.register','customers.edit','customers.delete','customers.import','invoices.view','invoices.pay','invoices.mass','routers.view','routers.manage','packages.view','packages.manage','users.view','users.manage','remote.customer','pppoe.view','topologi.view','topologi.manage','unmanaged.view','wa.send','wa.settings','wa.connect','wa.templates','wa.logs','wa.resend','wa.queue','cron.view','cron.run','mikrotik.test','olt.view','olt.manage'];

function buildGroups(user: any) {
  const groups: any[] = [];
  const perms = new Set(user.permissions || (user.role === 'super_admin' ? ALL_PERMS : []));
  const can = (k: string) => user.role === 'super_admin' || perms.has(k);
  const isAdmin = can('users.view');
  const isTech = can('customers.register') || can('topologi.manage') || can('remote.customer');
  groups.push({ label: 'Menu', items: [
    { href: '/dashboard', label: 'Dashboard', icon: Gauge, active: (p: string) => p === '/dashboard' },
  ]});
  const pelanggan: any[] = [];
  if (can('customers.register')) pelanggan.push({ href: '/customers/register', label: 'Register Pelanggan', icon: UserPlus });
  pelanggan.push({ href: '/customers?status=aktif', label: 'Pelanggan Aktif', icon: UserCheck, active: (p: string, s: string) => p === '/customers' && s.includes('status=aktif') });
  pelanggan.push({ href: '/customers?status=isolir', label: 'Pelanggan Isolir', icon: UserX, active: (p: string, s: string) => p === '/customers' && s.includes('status=isolir') });
  if (can('customers.import')) pelanggan.push({ href: '/customers/import', label: 'Impor Pelanggan', icon: Upload });
  pelanggan.push({ href: '/unmanaged', label: 'Unmanaged', icon: EyeOff });
  if (pelanggan.length) groups.push({ label: 'Pelanggan', items: pelanggan });
  const keuangan: any[] = [];
  if (can('invoices.view')) keuangan.push(
    { href: '/invoices?filter=berjalan', label: 'Tagihan Berjalan', badge: user?.invoiceCounts?.berjalan, icon: Receipt, active: (p: string, s: string) => p === '/invoices' && s.includes('filter=berjalan') },
    { href: '/invoices?filter=lunas', label: 'Tagihan Lunas', icon: CircleCheck, active: (p: string, s: string) => p === '/invoices' && s.includes('filter=lunas') },
    { href: '/invoices?filter=nunggak', label: 'Tagihan Nunggak', badge: user?.invoiceCounts?.nunggak, icon: TriangleAlert, active: (p: string, s: string) => p === '/invoices' && s.includes('filter=nunggak') },
  );
  if (can('invoices.mass')) keuangan.push(
    { href: '/invoices/mass', label: 'Buat tagihan', icon: Banknote },
  );
  if (keuangan.length) groups.push({ label: 'Keuangan', items: keuangan });
  const pengaturan: any[] = [];
  if (can('routers.view')) pengaturan.push({ href: '/routers', label: 'Router', icon: Network });
  if (can('packages.view')) pengaturan.push({ href: '/packages', label: 'Paket', icon: Package });
  if (can('users.view')) pengaturan.push({ href: '/users', label: 'Pengguna', icon: Users });
  if (can('topologi.view')) pengaturan.push({ href: '/topologi', label: 'Topologi ODP', icon: MapPin });
  if (can('olt.view')) pengaturan.push({ href: '/olt', label: 'OLT', icon: Cable });
  if (pengaturan.length) groups.push({ label: 'Pengaturan', items: pengaturan });
  const waSys: any[] = [];
  if (can('wa.settings')) waSys.push({ href: '/wa/settings', label: 'Pengaturan WA', icon: Settings });
  if (can('wa.connect')) waSys.push({ href: '/wa/connect', label: 'Sambungkan Device', icon: QrCode });
  if (can('wa.templates')) waSys.push({ href: '/wa/templates', label: 'Template Pesan', icon: FileText });
  if (can('wa.logs')) waSys.push({ href: '/wa/logs', label: 'Log Pengiriman', icon: ScrollText });
  if (can('cron.view')) waSys.push({ href: '/cron', label: 'Cron / Scheduler', icon: Clock });
  if (waSys.length) groups.push({ label: 'WhatsApp & Sistem', items: waSys });
  return groups;
}

function CloseMobileOnNav() {
  // shadcn Sidebar di mobile otomatis drawer (Sheet) — tutup drawer setiap pindah halaman.
  // Termasuk navigasi query-only (Aktif->Isolir) yang pathname-nya tidak berubah.
  const pathname = useLocation().pathname;
  const search = useSearchParams()[0]?.toString() || '';
  const { setOpenMobile } = useSidebar();
  React.useEffect(() => { setOpenMobile(false); }, [pathname, search, setOpenMobile]);
  return null;
}

export default function AppShell({ user, appName, appLogo, children }: any) {
  const pathname = useLocation().pathname || '/';
  // Reaktif terhadap perubahan query (status/filter) — pathname saja tidak cukup untuk /customers?status=...
  const searchParams = useSearchParams()[0];
  const search = searchParams && searchParams.toString() ? `?${searchParams.toString()}` : '';
  const groups = React.useMemo(() => buildGroups(user), [user]);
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
  const initials = (user?.name || user?.username || '?').split(' ').map((s: string) => s[0]).slice(0, 2).join('').toUpperCase();
  return (
    <SidebarProvider defaultOpen={false}>
      <CloseMobileOnNav />
      <Sidebar collapsible="offcanvas">
        <SidebarHeader>
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton size="lg" asChild>
                <Link to="/dashboard">
                  {appLogo ? <span className="flex h-8 items-center justify-center"><img src={appLogo} alt="Logo" className="h-8 w-auto object-contain" /></span>
                    : <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-foreground"><Receipt className="h-4 w-4" /></span>}
                  <span className="grid flex-1 text-left text-sm leading-tight">
                    <span className="truncate font-heading font-semibold">{appName}</span>
                                      </span>
                </Link>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarHeader>
        <SidebarSeparator />
        <SidebarContent>
          {groups.map((g: any) => (
            <SidebarGroup key={g.label}>
              <div className="px-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{g.label}</div>
              <SidebarGroupContent>
                <SidebarMenu>
                  {g.items.map((it: any) => {
                    const Icon = it.icon;
                    const active = it.active ? it.active(pathname, search) : pathname === it.href.split('?')[0];
                    return (
                      <SidebarMenuItem key={it.href + it.label}>
                        <SidebarMenuButton asChild isActive={active} tooltip={it.label}>
                          <Link to={it.href}><Icon className="h-4 w-4" /><span>{it.label}</span></Link>
                        </SidebarMenuButton>
                        {it.badge ? <SidebarMenuBadge>{it.badge}</SidebarMenuBadge> : null}
                      </SidebarMenuItem>
                    );
                  })}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          ))}
        </SidebarContent>
      </Sidebar>
      <SidebarInset>
        <header className="sticky top-0 z-40 flex h-14 min-w-0 items-center gap-1 border-b bg-background/95 px-3 backdrop-blur sm:gap-2 sm:px-4">
          <SidebarTrigger aria-label="Buka/tutup menu" className="-ml-1 shrink-0" />
          <span className="text-sm font-medium md:hidden">{appName}</span>
          <span className="ml-auto hidden min-w-0 truncate text-xs text-muted-foreground md:block">{new Intl.DateTimeFormat('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date())}</span>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="sm" className="h-11 shrink-0 gap-2 px-2 sm:h-9" aria-label="Menu pengguna">
                <Avatar className="h-8 w-8 rounded-lg"><AvatarFallback className="rounded-lg">{initials}</AvatarFallback></Avatar>
                <span className="hidden text-left text-sm leading-tight lg:grid">
                  <span className="max-w-32 truncate font-semibold">{user?.name}</span>
                  <span className="truncate text-xs text-muted-foreground capitalize">{String(user?.role || '').replace('_', ' ')}</span>
                </span>
                <ChevronDown className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent className="w-56" align="end">
              <DropdownMenuLabel>{user?.name}<div className="text-xs font-normal text-muted-foreground">@{user?.username}</div></DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem asChild><Link to="/profile"><KeyRound className="mr-2 h-4 w-4" />Ubah Profile</Link></DropdownMenuItem>
              <DropdownMenuItem disabled={loggingOut} onSelect={() => logout()}><LogOut className="mr-2 h-4 w-4" />{loggingOut ? 'Keluar…' : 'Logout'}</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </header>
        <main className="min-w-0 flex-1 p-3 sm:p-4 md:p-6">{children}</main>
        <footer className="border-t px-4 py-3 text-xs text-muted-foreground md:px-6">© {new Date().getFullYear()} {appName}</footer>
      </SidebarInset>
    </SidebarProvider>
  );
}
