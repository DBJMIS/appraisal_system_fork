"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { useAuth } from "@/hooks/use-auth";
import { cn } from "@/utils/cn";
import { NotificationBell } from "@/components/layout/notification-bell";
import { getBreadcrumb } from "@/lib/breadcrumb";
import { displayRoleLabel } from "@/lib/role-display";

interface TopNavProps {
  onMenuClick?: () => void;
  className?: string;
}

const MenuIcon = () => (
  <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
    <line x1="3" y1="12" x2="21" y2="12" />
    <line x1="3" y1="6" x2="21" y2="6" />
    <line x1="3" y1="18" x2="21" y2="18" />
  </svg>
);

const HelpIcon = () => (
  <svg className="h-[18px] w-[18px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
    <circle cx="12" cy="12" r="10" />
    <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" />
    <line x1="12" y1="17" x2="12.01" y2="17" />
  </svg>
);

const ChevronRightIcon = () => (
  <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
    <polyline points="9 18 15 12 9 6" />
  </svg>
);

const UserIcon = () => (
  <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
    <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
    <circle cx="12" cy="7" r="4" />
  </svg>
);

const LogOutIcon = () => (
  <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
    <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
    <polyline points="16 17 21 12 16 7" />
    <line x1="21" y1="12" x2="9" y2="12" />
  </svg>
);

export function TopNav({ onMenuClick, className }: TopNavProps) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [signOutOpen, setSignOutOpen] = useState(false);
  const { user, signOut } = useAuth();
  const breadcrumb = getBreadcrumb(pathname);

  const initials = user?.name
    ?.split(" ")
    .map((n) => n[0])
    .join("")
    .toUpperCase()
    .slice(0, 2) ?? "U";

  return (
    <header
      className={cn(
        "sticky top-0 z-50 flex h-14 shrink-0 items-center justify-between border-b border-ds-border bg-ds-background px-4 md:px-8",
        className
      )}
    >
      {/* Left: Mobile menu + Breadcrumb */}
      <div className="flex items-center gap-4">
        <button
          type="button"
          className="flex h-9 w-9 items-center justify-center rounded-ds-button text-ds-text-secondary transition-colors duration-100 hover:bg-ds-surface-hover hover:text-ds-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ds-focus lg:hidden"
          onClick={onMenuClick}
          aria-label="Toggle sidebar"
        >
          <MenuIcon />
        </button>
        
        <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-[13px]">
          {breadcrumb.parent && (
            <>
              <span className="text-ds-text-secondary">{breadcrumb.parent}</span>
              <span className="text-ds-text-muted" aria-hidden="true"><ChevronRightIcon /></span>
            </>
          )}
          <span className="font-medium text-ds-text-primary">{breadcrumb.current}</span>
        </nav>
      </div>

      {/* Right: Action buttons + User menu */}
      <div className="flex items-center gap-2">
        <NotificationBell />

        {/* Help button */}
        <button
          type="button"
          className="flex h-8 w-8 items-center justify-center rounded-ds-button text-ds-text-secondary transition-colors duration-100 hover:bg-ds-surface-hover hover:text-ds-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ds-focus"
          title="Help"
          aria-label="Help"
        >
          <HelpIcon />
        </button>

        {/* User dropdown */}
        <DropdownMenu open={open} onOpenChange={setOpen}>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" className="relative ml-2 h-11 gap-2.5 rounded-ds-button px-2 md:h-10" aria-label="Account menu">
              <Avatar className="h-8 w-8">
                <AvatarFallback className="border border-ds-border bg-ds-surface text-xs font-semibold text-ds-text-secondary">
                  {initials}
                </AvatarFallback>
              </Avatar>
              <span className="hidden min-w-0 text-left sm:block">
                <span className="block truncate text-[13px] font-medium text-ds-text-primary">{user?.name ?? "User"}</span>
                <span className="block truncate text-[12px] text-ds-text-secondary">
                  {displayRoleLabel({ roles: user?.roles, role: user?.role, headsDepartment: user?.heads_department })}
                </span>
              </span>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuLabel>
              <div className="flex flex-col space-y-1">
                <p className="text-sm font-medium text-ds-text-primary">{user?.name ?? "User"}</p>
                <p className="text-xs font-normal text-ds-text-secondary">{user?.email ?? "—"}</p>
                <p className="text-xs font-normal text-ds-text-secondary">
                  {displayRoleLabel({ roles: user?.roles, role: user?.role, headsDepartment: user?.heads_department })}
                </p>
              </div>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem asChild className="gap-2">
              <Link href="/profile">
                <UserIcon />
                Profile
              </Link>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              className="gap-2"
              onClick={() => {
                setOpen(false);
                setSignOutOpen(true);
              }}
            >
              <LogOutIcon />
              Sign out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        <Dialog open={signOutOpen} onOpenChange={setSignOutOpen}>
          <DialogContent showClose={false} className="sm:max-w-[400px]">
            <DialogHeader>
              <DialogTitle>Sign out</DialogTitle>
              <DialogDescription>Are you sure you want to sign out?</DialogDescription>
            </DialogHeader>
            <DialogFooter className="gap-2 sm:gap-0">
              <Button variant="outline" onClick={() => setSignOutOpen(false)}>
                Cancel
              </Button>
              <Button
                variant="default"
                onClick={async () => {
                  setSignOutOpen(false);
                  await signOut();
                }}
              >
                Confirm
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </header>
  );
}
