"use client";
import { motion } from "framer-motion";
import { ChevronRight, GraduationCap, LogOut, Menu, PanelLeft, Sparkles, UserRound } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, useSyncExternalStore, type ReactNode } from "react";
import { toast } from "sonner";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { fileUrl, messageOf } from "@/lib/api";
import { humanize, initials } from "@/lib/format";
import { useSession } from "@/lib/session";
import { cn } from "@/lib/utils";
import { CommandSearch } from "./command-search";
import { platformNavigation, schoolNavigation, visibleNavigation } from "./navigation";
import { NotificationBell } from "./notification-bell";
import { SubscriptionBanner } from "./subscription-banner";
import { ThemeToggle } from "./theme-toggle";

const KEY = "sms.sidebar";
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => (listeners.add(fn), () => void listeners.delete(fn));
function setCollapsed(value: boolean) {
  localStorage.setItem(KEY, value ? "collapsed" : "open");
  listeners.forEach((fn) => fn());
}

function Brand({ collapsed }: { collapsed?: boolean }) {
  const { school } = useSession();
  return (
    <div className="flex h-15 shrink-0 items-center gap-3 border-b border-sidebar-border px-3.5">
      {school?.logoFileId ? (
        // Private file behind the session cookie, so the image optimizer cannot fetch it.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={fileUrl(school.logoFileId)} alt="" className="size-8 shrink-0 rounded-lg border border-border object-contain bg-white p-0.5" />
      ) : (
        <span className="brand-gradient flex size-8 shrink-0 items-center justify-center rounded-xl text-white shadow-sm shadow-primary/25">
          <GraduationCap className="size-4.5" />
        </span>
      )}
      {!collapsed && (
        <div className="min-w-0">
          <span className="block truncate text-sm font-bold tracking-tight text-foreground">
            {school?.name ?? "PreSkool Platform"}
          </span>
          <span className="block truncate text-[11px] font-medium text-muted-foreground">
            {school ? "Campus ERP" : "Administration"}
          </span>
        </div>
      )}
    </div>
  );
}

function NavLinks({ collapsed, onNavigate, layoutPrefix = "desktop" }: { collapsed?: boolean; onNavigate?: () => void; layoutPrefix?: string }) {
  const session = useSession();
  const pathname = usePathname();
  const groups = visibleNavigation(session.user.userType === "platform" ? platformNavigation : schoolNavigation, session.can);
  // Some screens sit below another one, such as /app/staff/leave. Only the closest match is highlighted.
  const current = groups
    .flatMap((g) => g.items.map((i) => i.href))
    .filter((h) => pathname === h || (h !== "/app" && pathname.startsWith(`${h}/`)))
    .sort((a, b) => b.length - a.length)[0];

  return (
    <nav aria-label="Main" className="flex-1 space-y-4 overflow-y-auto px-2.5 py-3">
      {groups.map((group, i) => (
        <div key={group.label ?? i}>
          {group.label && (
            collapsed ? (
              <div className="mx-2 mb-2 border-t border-sidebar-border" />
            ) : (
              <p className="px-2.5 pb-1.5 text-[10px] font-bold tracking-widest text-muted-foreground uppercase">
                {group.label}
              </p>
            )
          )}
          <ul className="space-y-0.5">
            {group.items.map((item) => {
              const active = item.href === current;
              const link = (
                <Link
                  href={item.href}
                  onClick={onNavigate}
                  aria-current={active ? "page" : undefined}
                  aria-label={collapsed ? item.label : undefined}
                  className={cn(
                    "group relative flex h-9 items-center gap-2.5 rounded-xl px-2.5 text-sm outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-ring",
                    collapsed && "justify-center px-0",
                    active
                      ? "font-semibold text-sidebar-accent-foreground"
                      : "font-medium text-sidebar-foreground hover:bg-muted/70 hover:text-foreground",
                  )}
                >
                  {active && (
                    <motion.span
                      layoutId={`nav-active-${layoutPrefix}`}
                      transition={{ type: "spring", stiffness: 380, damping: 32 }}
                      className="absolute inset-0 -z-0 rounded-xl bg-sidebar-accent shadow-2xs ring-1 ring-primary/15"
                    />
                  )}
                  {active && !collapsed && (
                    <span aria-hidden className="absolute left-0 h-5 w-1 rounded-r-full bg-primary" />
                  )}
                  <item.icon
                    aria-hidden
                    className={cn(
                      "relative z-10 size-4 shrink-0 transition-transform duration-150 group-hover:scale-105",
                      active ? "text-primary" : "text-muted-foreground group-hover:text-foreground",
                    )}
                  />
                  {!collapsed && <span className="relative truncate">{item.label}</span>}
                </Link>
              );
              return (
                <li key={item.href}>
                  {collapsed ? (
                    <Tooltip>
                      <TooltipTrigger render={link} />
                      <TooltipContent side="right">{item.label}</TooltipContent>
                    </Tooltip>
                  ) : (
                    link
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

/** Menu groups that share an address but have no page of their own. */
const groupsOnly = new Set(["/app/fees", "/app/academics", "/app/platform"]);

function Breadcrumbs() {
  const parts = usePathname().split("/").filter(Boolean).slice(1);
  const crumbs = parts.map((part, i) => ({
    label: /^[0-9a-f-]{36}$/.test(part) ? "Details" : humanize(part.replaceAll("-", "_")),
    href: `/app/${parts.slice(0, i + 1).join("/")}`,
  }));
  return (
    <nav aria-label="Breadcrumb" className="min-w-0 flex-1">
      <ol className="flex items-center gap-1.5 text-sm text-muted-foreground">
        <li>
          {crumbs.length ? (
            <Link href="/app" className="transition-colors hover:text-foreground">Home</Link>
          ) : (
            <span aria-current="page" className="font-semibold text-foreground">Dashboard</span>
          )}
        </li>
        {crumbs.map((c, i) => (
          <li key={c.href} className="flex min-w-0 items-center gap-1.5">
            <ChevronRight aria-hidden className="size-3.5 shrink-0 text-muted-foreground/60" />
            {i === crumbs.length - 1 ? (
              <span aria-current="page" className="truncate font-semibold text-foreground">{c.label}</span>
            ) : groupsOnly.has(c.href) ? (
              <span className="truncate">{c.label}</span>
            ) : (
              <Link href={c.href} className="truncate transition-colors hover:text-foreground">{c.label}</Link>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}

function ProfileMenu() {
  const { user, roles, signOut } = useSession();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size="icon"
            className="rounded-full ring-2 ring-primary/15 transition-all hover:ring-primary/40"
          />
        }
      >
        <span className="sr-only">Account menu</span>
        <Avatar aria-hidden className="size-8">
          <AvatarFallback className="brand-gradient text-xs font-semibold text-white">
            {initials(user.name)}
          </AvatarFallback>
        </Avatar>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64 rounded-xl p-1.5">
        <DropdownMenuGroup>
          <DropdownMenuLabel className="rounded-lg bg-muted/60 px-3 py-2.5 font-normal">
            <span className="block truncate text-sm font-semibold text-foreground">{user.name}</span>
            <span className="block truncate text-xs text-muted-foreground">{user.email}</span>
            {roles.length > 0 && (
              <span className="mt-1.5 inline-flex items-center gap-1 rounded-full bg-accent px-2 py-0.5 text-[10px] font-semibold text-primary">
                <Sparkles className="size-2.5" />
                {roles.map((r) => r.name).join(", ")}
              </span>
            )}
          </DropdownMenuLabel>
        </DropdownMenuGroup>
        <DropdownMenuSeparator className="my-1.5" />
        <DropdownMenuItem render={<Link href="/app/account" />} className="rounded-lg">
          <UserRound /> Account and security
        </DropdownMenuItem>
        <DropdownMenuItem
          variant="destructive"
          className="rounded-lg"
          onClick={() => void signOut().catch((e: unknown) => toast.error(messageOf(e)))}
        >
          <LogOut /> Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const collapsed = useSyncExternalStore(subscribe, () => localStorage.getItem(KEY) === "collapsed", () => false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const pathname = usePathname();
  return (
    <div className="flex min-h-dvh">
      <a
        href="#content"
        className="sr-only z-50 rounded-lg bg-primary px-3 py-2 text-sm text-primary-foreground focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
      >
        Skip to content
      </a>

      {/* Desktop Sidebar */}
      <motion.aside
        initial={false}
        animate={{ width: collapsed ? 68 : 244 }}
        transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
        className="sticky top-0 hidden h-dvh shrink-0 flex-col overflow-hidden border-r border-sidebar-border bg-sidebar shadow-xs md:flex"
      >
        <Brand collapsed={collapsed} />
        <NavLinks collapsed={collapsed} layoutPrefix="desktop" />
      </motion.aside>

      {/* Mobile Navigation Drawer */}
      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetContent side="left" className="w-72 gap-0 border-sidebar-border bg-sidebar p-0">
          <SheetTitle className="sr-only">Navigation</SheetTitle>
          <Brand />
          <NavLinks onNavigate={() => setMobileOpen(false)} layoutPrefix="mobile" />
        </SheetContent>
      </Sheet>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="glass-panel sticky top-0 z-30 flex h-15 items-center gap-2 border-b border-border/80 px-3 sm:gap-2.5 md:px-5">
          <Button
            variant="ghost"
            size="icon"
            className="rounded-xl md:hidden"
            aria-label="Open navigation"
            onClick={() => setMobileOpen(true)}
          >
            <Menu />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="hidden rounded-xl md:inline-flex"
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-expanded={!collapsed}
            onClick={() => setCollapsed(!collapsed)}
          >
            <PanelLeft />
          </Button>
          <Breadcrumbs />
          <CommandSearch />
          <ThemeToggle />
          <NotificationBell />
          <ProfileMenu />
        </header>
        <SubscriptionBanner />

        <motion.main
          id="content"
          tabIndex={-1}
          key={pathname}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
          className="min-w-0 flex-1 p-3 outline-none sm:p-4 md:p-6"
        >
          {children}
        </motion.main>
      </div>
    </div>
  );
}
