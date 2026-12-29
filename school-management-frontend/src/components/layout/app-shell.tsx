"use client";
import { motion } from "framer-motion";
import { ChevronDown, ChevronRight, GraduationCap, LogOut, Menu, PanelLeft, Sparkles, UserRound } from "lucide-react";
import Link, { useLinkStatus } from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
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
import { AssistantPanel } from "./assistant-panel";
import { CommandSearch } from "./command-search";
import { closestHref, placeOf, platformNavigation, schoolNavigation, visibleNavigation } from "./navigation";
import { NotificationBell } from "./notification-bell";
import { SubscriptionBanner } from "./subscription-banner";
import { ThemeToggle } from "./theme-toggle";

const KEY = "sms.sidebar";
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => (listeners.add(fn), () => void listeners.delete(fn));
const CLOSED_KEY = "sms.sidebar.closed";
function remember(key: string, value: string) {
  localStorage.setItem(key, value);
  listeners.forEach((fn) => fn());
}
const setCollapsed = (value: boolean) => remember(KEY, value ? "collapsed" : "open");
const setClosed = (labels: string[]) => remember(CLOSED_KEY, labels.filter(Boolean).join("|"));

function Brand({ collapsed }: { collapsed?: boolean }) {
  const { school } = useSession();
  return (
    <div className="flex h-15 shrink-0 items-center gap-3 border-b border-sidebar-border px-4">
      {school?.logoFileId ? (
        // Private file behind the session cookie, so the image optimizer cannot fetch it.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={fileUrl(school.logoFileId)} alt="" className="size-9 shrink-0 rounded-lg bg-white object-contain p-0.5" />
      ) : (
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-marigold text-[#16214d]">
          <GraduationCap className="size-5" />
        </span>
      )}
      {!collapsed && (
        <div className="min-w-0">
          <span className="block truncate font-heading text-sm font-semibold text-white">{school?.name ?? "PreSkool Platform"}</span>
          <span className="block truncate text-[11px] text-sidebar-foreground/85">{school ? "School workspace" : "Administration"}</span>
        </div>
      )}
    </div>
  );
}

/** Shows that a page is on its way, when it takes long enough to notice. */
function NavPending() {
  const { pending } = useLinkStatus();
  return <span aria-hidden className={cn("ml-auto size-1.5 shrink-0 rounded-full bg-marigold opacity-0 transition-opacity delay-150", pending && "animate-pulse opacity-100")} />;
}

function NavLinks({ collapsed, onNavigate, layoutPrefix = "desktop" }: { collapsed?: boolean; onNavigate?: () => void; layoutPrefix?: string }) {
  const session = useSession();
  const pathname = usePathname();
  const nav = useRef<HTMLElement>(null);
  const closed = useSyncExternalStore(subscribe, () => localStorage.getItem(CLOSED_KEY) ?? "", () => "").split("|");
  const groups = visibleNavigation(session.user.userType === "platform" ? platformNavigation : schoolNavigation, session.can);
  const current = closestHref(groups.flatMap((g) => g.items.map((i) => i.href)), pathname);
  // The menu is longer than most screens, so the open page is brought into view.
  useEffect(() => { nav.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: "nearest" }); }, [current]);
  const toggle = (label: string) => setClosed(closed.includes(label) ? closed.filter((l) => l !== label) : [...closed, label]);

  return (
    <nav ref={nav} aria-label="Main" className="flex-1 space-y-3.5 overflow-y-auto px-3 py-3.5">
      {groups.map((group, i) => {
        const shut = Boolean(!collapsed && group.label && closed.includes(group.label));
        return (
          <div key={group.label ?? i} data-area={group.area}>
            {group.label && (collapsed ? <div className="mx-2 mb-2 border-t border-sidebar-border" /> : (
              <button type="button" aria-expanded={!shut} onClick={() => toggle(group.label!)} className="group/label mb-1 flex w-full items-center gap-2 rounded-md px-2.5 py-1 text-left text-xs font-medium text-sidebar-foreground/80 outline-none transition-colors hover:text-white focus-visible:ring-2 focus-visible:ring-sidebar-ring">
                <span aria-hidden className="h-3 w-0.5 rounded-full bg-area" />
                {group.label}
                <ChevronDown aria-hidden className={cn("ml-auto size-3.5 opacity-50 transition-transform duration-200 group-hover/label:opacity-100", shut && "-rotate-90")} />
              </button>
            ))}
            {!shut && (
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
                        "group relative flex h-9 items-center gap-3 rounded-lg px-2.5 text-[13.5px] outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-sidebar-ring",
                        collapsed && "justify-center px-0",
                        active ? "font-semibold text-sidebar-accent-foreground" : "font-medium text-sidebar-foreground hover:bg-white/6 hover:text-white",
                      )}
                    >
                      {active && (
                        <motion.span layoutId={`nav-active-${layoutPrefix}`} transition={{ type: "spring", stiffness: 420, damping: 36 }} className="absolute inset-0 rounded-lg bg-sidebar-accent">
                          <span aria-hidden className="absolute top-2 bottom-2 left-0 w-[3px] rounded-r-full bg-marigold" />
                        </motion.span>
                      )}
                      <item.icon aria-hidden className="relative size-[17px] shrink-0 text-area transition-transform duration-200 group-hover:scale-110" />
                      {!collapsed && <><span className="relative truncate">{item.label}</span><NavPending /></>}
                    </Link>
                  );
                  return (
                    <li key={item.href}>
                      {collapsed ? <Tooltip><TooltipTrigger render={link} /><TooltipContent side="right">{item.label}</TooltipContent></Tooltip> : link}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        );
      })}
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
            className="rounded-full ring-2 ring-marigold/50 transition-all hover:ring-marigold"
          />
        }
      >
        <span className="sr-only">Account menu</span>
        <Avatar aria-hidden className="size-8">
          <AvatarFallback className="bg-ink text-xs font-semibold text-white dark:bg-marigold dark:text-[#18181b]">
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
  const { area } = placeOf(pathname);
  // On the body, so that dialogs and menus outside this tree get the colour too.
  useEffect(() => { document.body.dataset.area = area; return () => { delete document.body.dataset.area; }; }, [area]);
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
        animate={{ width: collapsed ? 68 : 252 }}
        transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
        className="sticky top-0 hidden h-dvh shrink-0 flex-col overflow-hidden bg-sidebar on-ink squared md:flex"
      >
        <Brand collapsed={collapsed} />
        <NavLinks collapsed={collapsed} layoutPrefix="desktop" />
      </motion.aside>

      {/* Mobile Navigation Drawer */}
      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetContent className="on-ink squared w-72 gap-0 border-sidebar-border bg-sidebar p-0 [&_[data-slot=sheet-close]]:text-white">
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
          <AssistantPanel />
          <ThemeToggle />
          <NotificationBell />
          <ProfileMenu />
        </header>
        <SubscriptionBanner />

        <motion.main
          id="content"
          tabIndex={-1}
          key={pathname}
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
          className="mx-auto w-full max-w-[1720px] min-w-0 flex-1 p-3 outline-none sm:p-4 md:p-5"
        >
          {children}
        </motion.main>
      </div>
    </div>
  );
}
