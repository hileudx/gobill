// Menu pengguna di header (shadcn DropdownMenu): avatar inisial, profil, logout.
"use client";
import * as React from "react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Link } from "@/lib/router";
import { cn } from "cn";
import { ChevronDown, CircleUserRound, LogOut, Settings } from "lucide-react";

export default function UserDropdown({ user, loggingOut, onLogout }: any) {
  const [isOpen, setIsOpen] = React.useState(false);
  const initials = (user?.name || user?.username || "?")
    .split(" ")
    .map((s: string) => s[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
  return (
    <DropdownMenu open={isOpen} onOpenChange={setIsOpen}>
      <DropdownMenuTrigger asChild>
        <button type="button" className="flex items-center" aria-label="Menu pengguna">
          <span className="me-3 flex h-11 w-11 items-center justify-center rounded-lg bg-accent text-sm font-semibold text-accent-foreground">
            {initials}
          </span>
          <span className="me-1 hidden max-w-32 truncate text-left text-sm leading-tight sm:block">
            <span className="block truncate font-medium">{user?.name}</span>
            <span className="block truncate text-xs capitalize text-muted-foreground">
              {String(user?.role || "").replace("_", " ")}
            </span>
          </span>
          <ChevronDown
            className={cn(
              "size-5 text-muted-foreground duration-200",
              isOpen ? "rotate-180" : "rotate-0",
            )}
          />
        </button>
      </DropdownMenuTrigger>

      <DropdownMenuContent align="end" sideOffset={12} className="w-[260px] p-3">
        <div className="px-3 py-2">
          <span className="block text-sm font-medium">
            {user?.name}
          </span>
          <span className="mt-0.5 block text-xs text-muted-foreground">
            @{user?.username} • {String(user?.role || "").replace("_", " ")}
          </span>
        </div>

        <DropdownMenuSeparator />

        <DropdownMenuItem asChild>
          <Link to="/profile">
            <CircleUserRound className="size-6" />
            Ubah Profile
          </Link>
        </DropdownMenuItem>

        <DropdownMenuItem asChild>
          <Link to="/profile">
            <Settings className="size-6" />
            Pengaturan Akun
          </Link>
        </DropdownMenuItem>

        <DropdownMenuSeparator />

        <DropdownMenuItem
          disabled={loggingOut}
          onSelect={() => onLogout?.()}
          variant="destructive"
        >
          <LogOut className="size-6" />
          {loggingOut ? "Keluar…" : "Keluar"}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
