// @ts-nocheck
'use client';
import * as React from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { toast } from 'sonner';
import {
  Sidebar, SidebarContent, SidebarGroup, SidebarGroupContent, SidebarHeader,
  SidebarInset, SidebarMenu, SidebarMenuButton, SidebarMenuItem, SidebarMenuBadge,
  SidebarProvider, SidebarSeparator, SidebarTrigger, useSidebar,
} from '@/components/ui/sidebar';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import ModeToggle from './ModeToggle';
import { Gauge, UserPlus, UserCheck, UserX, EyeOff, Receipt, CircleCheck, TriangleAlert, Banknote, Network, Package, Users, MapPin, Settings, QrCode, FileText, ScrollText, Clock, LogOut, KeyRound, Leaf, ChevronDown } from 'lucide-react';

function buildGroups(user: any) {
  const groups: any[] = [];
  const isAdmin = user.role === 'super_admin';
  const isTech = isAdmin || user.role === 'teknisi';
  groups.push({ label: 'Menu', items: [
    { href: '/dashboard', label: 'Dashboard', icon: Gauge, active: (p: string) => p === '/dashboard' },
  ]});
  const pelanggan: any[] = [];
  if (isTech) pelanggan.push({ href: '/customers/register', label: 'Register Pelanggan', icon: UserPlus });
  pelanggan.push({ href: '/customers?status=aktif', label: 'Pelanggan Aktif', icon: UserCheck, active: (p: string, s: string) => p === '/customers' && s.includes('status=aktif') });
  pelanggan.push({ href: '/customers?status=isolir', label: 'Pelanggan Isolir', icon: UserX, active: (p: string, s: string) => p === '/customers' && s.includes('status=isolir') });
  pelanggan.push({ href: '/unmanaged', label: 'Unmanaged', icon: EyeOff });
  if (pelanggan.length) groups.push({ label: 'Pelanggan', items: pelanggan });
  const keuangan: any[] = [
    { href: '/invoices?filter=berjalan', label: 'Tagihan Berjalan', icon: Receipt, active: (p: string, s: string) => p === '/invoices' && s.includes('filter=berjalan') },
    { href: '/invoices?filter=lunas', label: 'Tagihan Lunas', icon: CircleCheck, active: (p: string, s: string) => p === '/invoices' && s.includes('filter=lunas') },
    { href: '/invoices?filter=nunggak', label: 'Tagihan Nunggak', icon: TriangleAlert, active: (p: string, s: string) => p === '/invoices' && s.includes('filter=nunggak') },
  ];
  if (isAdmin) keuangan.push(
    { href: '/invoices/mass', label: 'Tagihan Massal', icon: Banknote },
  );
  groups.push({ label: 'Keuangan', items: keuangan });
  const pengaturan: any[] = [];
  if (isAdmin) pengaturan.push(
    { href: '/routers', label: 'Router', icon: Network },
    { href: '/packages', label: 'Paket', icon: Package },
    { href: '/users', label: 'Pengguna', icon: Users },
  );
  if (isTech) pengaturan.push({ href: '/topologi', label: 'Topologi ODP', icon: MapPin });
  if (pengaturan.length) groups.push({ label: 'Pengaturan', items: pengaturan });
  if (isAdmin) groups.push({ label: 'WhatsApp & Sistem', items: [
    { href: '/wa/settings', label: 'Pengaturan WA', icon: Settings },
    { href: '/wa/connect', label: 'Sambungkan Device', icon: QrCode },
    { href: '/wa/templates', label: 'Template Pesan', icon: FileText },
    { href: '/wa/logs', label: 'Log Pengiriman', icon: ScrollText },
    { href: '/cron', label: 'Cron / Scheduler', icon: Clock },
  ]});
  return groups;
}

function CloseMobileOnNav() {
  // shadcn Sidebar di mobile otomatis drawer (Sheet) — tutup drawer setiap pindah halaman.
  const pathname = usePathname();
  const { setOpenMobile } = useSidebar();
  React.useEffect(() => { setOpenMobile(false); }, [pathname, setOpenMobile]);
  return null;
}

export default function AppShell({ user, appName, appLogo, children }: any) {
  const pathname = usePathname() || '/';
  const router = useRouter();
  const [search, setSearch] = React.useState('');
  React.useEffect(() => { setSearch(typeof window !== 'undefined' ? window.location.search : ''); }, [pathname]);
  const groups = React.useMemo(() => buildGroups(user), [user]);
  async function logout() {
    try { await fetch('/api/auth/logout', { method: 'POST' }); } catch {}
    toast.success('Logout berhasil. Sampai jumpa!');
    router.push('/login'); router.refresh();
  }
  const initials = (user?.name || user?.username || '?').split(' ').map((s: string) => s[0]).slice(0, 2).join('').toUpperCase();
  return (
    <SidebarProvider>
      <CloseMobileOnNav />
      <Sidebar collapsible="icon">
        <SidebarHeader>
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton size="lg" asChild>
                <Link href="/dashboard">
                  {appLogo ? <span className="flex h-8 w-8 items-center justify-center overflow-hidden rounded-lg"><img src={appLogo} alt="Logo" className="h-8 w-8 object-contain" /></span>
                    : <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-foreground"><Leaf className="h-4 w-4" /></span>}
                  <span className="grid flex-1 text-left text-sm leading-tight">
                    <span className="truncate font-semibold">{appName}</span>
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
                          <Link href={it.href}><Icon className="h-4 w-4" /><span>{it.label}</span></Link>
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
          <ModeToggle />
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="sm" className="h-11 shrink-0 gap-2 px-2 sm:h-9" aria-label="Menu pengguna">
                <Avatar className="h-8 w-8 rounded-lg"><AvatarFallback className="rounded-lg">{initials}</AvatarFallback></Avatar>
                <span className="hidden text-left text-sm leading-tight lg:grid">
                  <span className="max-w-32 truncate font-semibold">{user?.name}</span>
                  <span className="truncate text-xs text-muted-foreground">{String(user?.role || '').replace('_', ' ')}</span>
                </span>
                <ChevronDown className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent className="w-56" align="end">
              <DropdownMenuLabel>{user?.name}<div className="text-xs font-normal text-muted-foreground">@{user?.username}</div></DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem asChild><Link href="/profile"><KeyRound className="mr-2 h-4 w-4" />Ubah Profile</Link></DropdownMenuItem>
              <DropdownMenuItem onSelect={() => logout()}><LogOut className="mr-2 h-4 w-4" />Logout</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </header>
        <main className="min-w-0 flex-1 p-3 sm:p-4 md:p-6">{children}</main>
        <footer className="border-t px-4 py-3 text-xs text-muted-foreground md:px-6">© {new Date().getFullYear()} {appName}</footer>
      </SidebarInset>
    </SidebarProvider>
  );
}
