// Ported from TailAdmin free-nextjs-admin-dashboard (MIT) — layout/app-layout/header
// Disesuaikan: search berfungsi (ke /customers?q=), tanpa dropdown notifikasi contoh,
// ikon lucide, router internal.
"use client";
// @ts-nocheck
import * as React from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useSidebar } from "@/components/ui/sidebar";
import { Link, useRouter } from "@/lib/router";
import { cn } from "cn";
import { Ellipsis, Menu, Receipt, Search, X } from "lucide-react";
import ThemeToggleButton from "./theme-toggler";
import UserDropdown from "./user-dropdown";

export default function AppHeader({ user, appName, appLogo, loggingOut, onLogout }: any) {
  const inputRef = React.useRef<HTMLInputElement>(null);
  const [isApplicationMenuOpen, setApplicationMenuOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const { openMobile, toggleSidebar } = useSidebar();
  const router = useRouter();

  React.useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key === "k") {
        event.preventDefault();
        inputRef.current?.focus();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, []);

  function onSearch(e: any) {
    e.preventDefault();
    const q = query.trim();
    router.push(q ? `/customers?q=${encodeURIComponent(q)}` : "/customers");
  }

  return (
    <header className="sticky top-0 z-50 flex w-full shrink-0 border-gray-200 bg-white xl:border-b dark:border-gray-800 dark:bg-gray-900">
      <div className="flex grow flex-col items-center justify-between xl:flex-row xl:px-6">
        {/* Left side content */}
        <div className="flex w-full items-center justify-between gap-2 border-b border-gray-200 px-3 py-3 sm:gap-4 xl:justify-normal xl:border-b-0 xl:px-0 xl:py-4 dark:border-gray-800">
          <Button
            variant="outline"
            size="icon"
            className="text-gray-500 lg:size-11 dark:text-gray-400"
            onClick={toggleSidebar}
            aria-label="Buka/tutup sidebar"
          >
            {openMobile ? <X className="size-6" /> : <Menu className="size-6" />}
          </Button>

          <Link to="/dashboard" className="flex items-center gap-2 xl:hidden">
            {appLogo ? (
              <img src={appLogo} alt={appName} className="h-8 w-auto max-w-[150px] object-contain dark:hidden" />
            ) : (
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-500 text-white">
                <Receipt className="h-4 w-4" />
              </span>
            )}
            <span className="font-heading text-base font-semibold text-gray-900 dark:text-white">{appName}</span>
          </Link>

          <Button
            variant="ghost"
            size="icon"
            onClick={() => setApplicationMenuOpen(!isApplicationMenuOpen)}
            aria-label="Menu aplikasi"
            className="text-gray-700 xl:hidden dark:text-gray-400"
          >
            <Ellipsis className="size-6" />
          </Button>

          <div className="hidden xl:block">
            <form onSubmit={onSearch}>
              <div className="relative xl:w-[430px]">
                <Search className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-gray-500 dark:text-gray-400" />
                <Input
                  ref={inputRef}
                  type="text"
                  value={query}
                  onChange={(e: any) => setQuery(e.target.value)}
                  placeholder="Cari pelanggan…"
                  aria-label="Cari pelanggan"
                  className="rounded-full border-gray-200 bg-transparent ps-11 pe-14 shadow-none dark:border-gray-800 dark:bg-white/3"
                />
                <span className="pointer-events-none absolute top-1/2 right-3 flex -translate-y-1/2 items-center gap-0.5 rounded-lg border border-gray-200 bg-gray-50 px-1.75 py-[4.5px] text-xs tracking-[-0.2px] text-gray-500 dark:border-gray-800 dark:bg-white/3 dark:text-gray-400">
                  <span>⌘</span>
                  <span>K</span>
                </span>
              </div>
            </form>
          </div>
        </div>

        {/* Right side content */}
        <div
          className={cn(
            "flex w-full items-center justify-between gap-4 px-5 py-4 shadow-theme-md xl:flex xl:justify-end xl:px-0 xl:shadow-none",
            isApplicationMenuOpen ? "flex" : "hidden",
          )}
        >
          <div className="flex items-center gap-2 2xsm:gap-3">
            <ThemeToggleButton />
          </div>
          <UserDropdown user={user} loggingOut={loggingOut} onLogout={onLogout} />
        </div>
      </div>
    </header>
  );
}
