// Ported from TailAdmin free-nextjs-admin-dashboard (MIT) — layout/app-layout/sidebar/*
// Disesuaikan: data menu dari permission GoBill, Link router internal, ikon lucide.
"use client";
// @ts-nocheck
import * as React from "react";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuItem as UiSidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar";
import { Link, useLocation, useSearchParams } from "@/lib/router";
import { cn } from "cn";
import {
  Gauge, UserPlus, UserCheck, UserX, Upload, EyeOff, Cable, Receipt, CircleCheck,
  TriangleAlert, Banknote, Network, Package, Ticket, Users, MapPin, Settings,
  QrCode, FileText, ScrollText, Clock, MoreHorizontal, BellRing,
} from "lucide-react";

const ALL_PERMS = ['dashboard','customers.view','customers.register','customers.edit','customers.delete','customers.import','invoices.view','invoices.pay','invoices.mass','routers.view','routers.manage','packages.view','packages.manage','hotspot.view','hotspot.generate','users.view','users.manage','remote.customer','pppoe.view','topologi.view','topologi.manage','unmanaged.view','wa.send','wa.settings','wa.connect','wa.templates','wa.logs','wa.resend','wa.queue','cron.view','cron.run','mikrotik.test','olt.view','olt.manage'];

function buildGroups(user: any) {
  const groups: any[] = [];
  const perms = new Set(user.permissions || (user.role === 'super_admin' ? ALL_PERMS : []));
  const can = (k: string) => user.role === 'super_admin' || perms.has(k);
  groups.push({ label: 'Menu', items: [
    { href: '/dashboard', label: 'Dashboard', icon: Gauge, active: (p: string) => p === '/dashboard' },
  ]});
  const pelanggan: any[] = [];
  if (can('customers.register')) pelanggan.push({ href: '/customers/register', label: 'Register Pelanggan', icon: UserPlus });
  pelanggan.push({ href: '/customers?status=aktif', label: 'Pelanggan Aktif', icon: UserCheck, active: (p: string, s: string) => p === '/customers' && s.includes('status=aktif') });
  pelanggan.push({ href: '/customers?status=isolir', label: 'Pelanggan Isolir', icon: UserX, active: (p: string, s: string) => p === '/customers' && s.includes('status=isolir') });
  if (can('customers.import')) pelanggan.push({ href: '/customers/import', label: 'Impor Pelanggan', icon: Upload });
  pelanggan.push({ href: '/unmanaged', label: 'PPPoE Belum Terdaftar', icon: EyeOff });
  if (pelanggan.length) groups.push({ label: 'Pelanggan', items: pelanggan });
  const keuangan: any[] = [];
  if (can('invoices.view')) keuangan.push(
    { href: '/invoices?filter=berjalan', label: 'Tagihan Berjalan', badge: user?.invoiceCounts?.berjalan, icon: Receipt, active: (p: string, s: string) => p === '/invoices' && s.includes('filter=berjalan') },
    { href: '/invoices?filter=lunas', label: 'Tagihan Lunas', icon: CircleCheck, active: (p: string, s: string) => p === '/invoices' && s.includes('filter=lunas') },
    { href: '/invoices?filter=nunggak', label: 'Tagihan Nunggak', badge: user?.invoiceCounts?.nunggak, icon: TriangleAlert, active: (p: string, s: string) => p === '/invoices' && s.includes('filter=nunggak') },
  );
  if (can('invoices.mass')) keuangan.push(
    { href: '/invoices/mass', label: 'Buat Tagihan', icon: Banknote },
  );
  if (keuangan.length) groups.push({ label: 'Keuangan', items: keuangan });
  const pengaturan: any[] = [];
  if (can('routers.view')) pengaturan.push({ href: '/routers', label: 'Router MikroTik', icon: Network });
  if (can('packages.view')) pengaturan.push({ href: '/packages', label: 'Paket Internet', icon: Package });
  if (can('hotspot.view')) pengaturan.push({ href: '/hotspot', label: 'Voucher Hotspot', icon: Ticket });
  if (can('users.view')) pengaturan.push({ href: '/users', label: 'Pengguna', icon: Users });
  if (can('topologi.view')) pengaturan.push({ href: '/topologi', label: 'Topologi ODP', icon: MapPin });
  if (can('olt.view')) pengaturan.push({ href: '/olt', label: 'OLT', icon: Cable });
  if (pengaturan.length) groups.push({ label: 'Pengaturan', items: pengaturan });
  const waSys: any[] = [];
  if (can('wa.send')) waSys.push({ href: '/reminder', label: 'Reminder WA', icon: BellRing });
  if (can('wa.settings')) waSys.push({ href: '/wa/settings', label: 'Pengaturan WA', icon: Settings });
  if (can('wa.connect')) waSys.push({ href: '/wa/connect', label: 'Sambungkan WhatsApp', icon: QrCode });
  if (can('wa.templates')) waSys.push({ href: '/wa/templates', label: 'Template Pesan WA', icon: FileText });
  if (can('wa.logs')) waSys.push({ href: '/wa/logs', label: 'Log Pengiriman WA', icon: ScrollText });
  if (can('cron.view')) waSys.push({ href: '/cron', label: 'Cron / Scheduler', icon: Clock });
  if (waSys.length) groups.push({ label: 'WhatsApp & Sistem', items: waSys });
  return groups;
}

export default function AppSidebar({ user, appName, appLogo }: any) {
  const { open, isMobile, isHovered } = useSidebar();
  const pathname = useLocation().pathname || "/";
  const searchParams = useSearchParams()[0];
  const search = searchParams && searchParams.toString() ? `?${searchParams.toString()}` : "";
  const showContent = open || isHovered || isMobile;
  const groups = React.useMemo(() => buildGroups(user), [user]);

  return (
    <Sidebar side="left" collapsible="icon">
      <SidebarHeader className="px-5 pt-5 pb-8">
        <Link
          to="/dashboard"
          className={cn("flex items-center gap-2.5", !showContent ? "justify-center" : "justify-start")}
        >
          {appLogo ? (
            <img src={appLogo} alt={appName} className={cn("object-contain dark:hidden", showContent ? "h-10 w-auto max-w-[170px]" : "h-8 w-8")} />
          ) : (
            <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-brand-500 text-white">
              <Receipt className="h-5 w-5" />
            </span>
          )}
          {showContent && appLogo ? (
            <span className="hidden truncate font-heading text-lg font-semibold text-gray-900 lg:block dark:text-white">{appName}</span>
          ) : null}
          {showContent && !appLogo ? (
            <span className="truncate font-heading text-lg font-semibold text-gray-900 dark:text-white">{appName}</span>
          ) : null}
        </Link>
      </SidebarHeader>

      <SidebarContent className="custom-scrollbar px-5 duration-300 ease-linear">
        <nav className="mb-6">
          <div className="flex flex-col gap-4">
            {groups.map((g: any) => (
              <SidebarGroup key={g.label} className="p-0">
                <div
                  className={cn(
                    "mb-4 flex h-auto p-0 text-xs leading-5 text-gray-400 uppercase dark:text-gray-500",
                    !showContent ? "justify-center" : "justify-start",
                  )}
                >
                  {showContent ? g.label : <MoreHorizontal className="size-5" />}
                </div>
                <SidebarMenu className="gap-1">
                  {g.items.map((it: any) => {
                    const Icon = it.icon;
                    const active = it.active ? it.active(pathname, search) : pathname === it.href.split("?")[0];
                    return (
                      <UiSidebarMenuItem key={it.href + it.label}>
                        <Link
                          to={it.href}
                          title={!showContent ? it.label : undefined}
                          aria-label={!showContent ? it.label : undefined}
                          className={cn(
                            "group menu-item",
                            active ? "menu-item-active" : "menu-item-inactive",
                            !showContent ? "lg:justify-center" : "lg:justify-start",
                          )}
                        >
                          <span className={cn(active ? "menu-item-icon-active" : "menu-item-icon-inactive")}>
                            <Icon className="size-5" />
                          </span>
                          {showContent && <span className="menu-item-text flex-1">{it.label}</span>}
                          {Boolean(it.badge) && showContent && (
                            <span
                              className={cn(
                                "menu-dropdown-badge ms-auto",
                                active ? "menu-dropdown-badge-active" : "menu-dropdown-badge-inactive",
                              )}
                            >
                              {it.badge}
                            </span>
                          )}
                        </Link>
                      </UiSidebarMenuItem>
                    );
                  })}
                </SidebarMenu>
              </SidebarGroup>
            ))}
          </div>
        </nav>
      </SidebarContent>
    </Sidebar>
  );
}
