"use client";
import { motion } from "framer-motion";
import { ChevronRight, GraduationCap, LogOut, Menu, PanelLeft, UserRound } from "lucide-react";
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
import { platformNavigation, schoolNavigation, visibleNavigation } from "./navigation";
import { NotificationBell } from "./notification-bell";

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
    <div className="flex h-13 shrink-0 items-center gap-2.5 border-b px-3.5">
      {school?.logoFileId ? (
        // Private file behind the session cookie, so the image optimizer cannot fetch it.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={fileUrl(school.logoFileId)} alt="" className="size-7 shrink-0 rounded-md object-contain" />
      ) : (
        <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-primary text-primary-foreground"><GraduationCap className="size-4" /></span>
      )}
      {!collapsed && <span className="truncate text-sm font-semibold">{school?.name ?? "Platform"}</span>}
    </div>
  );
}
function NavLinks({ collapsed, onNavigate }: { collapsed?: boolean; onNavigate?: () => void }) {
  const session = useSession();
  const pathname = usePathname();
  const groups = visibleNavigation(session.user.userType === "platform" ? platformNavigation : schoolNavigation, session.can);
  // Some screens sit below another one, such as /app/staff/leave. Only the closest match is highlighted.
  const current = groups.flatMap((g) => g.items.map((i) => i.href)).filter((h) => pathname === h || (h !== "/app" && pathname.startsWith(`${h}/`))).sort((a, b) => b.length - a.length)[0];
  return (
    <nav aria-label="Main" className="flex-1 space-y-4 overflow-y-auto p-2">
      {groups.map((group, i) => (
        <div key={group.label ?? i}>
          {group.label && (collapsed ? <div className="mx-2 mb-2 border-t" /> : <p className="px-2 pb-1 text-xs text-muted-foreground">{group.label}</p>)}
          <ul className="space-y-0.5">
            {group.items.map((item) => {
              const active = item.href === current;
              const link = (
                <Link href={item.href} onClick={onNavigate} aria-current={active ? "page" : undefined} aria-label={collapsed ? item.label : undefined}
                  className={cn("flex h-8 items-center gap-2.5 rounded-md px-2.5 text-sm text-sidebar-foreground outline-none transition-colors hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-ring", active && "bg-sidebar-accent font-medium text-sidebar-accent-foreground")}>
                  <item.icon aria-hidden className="size-4 shrink-0" />
                  {!collapsed && <span className="truncate">{item.label}</span>}
                </Link>
              );
              return <li key={item.href}>{collapsed ? <Tooltip><TooltipTrigger render={link} /><TooltipContent side="right">{item.label}</TooltipContent></Tooltip> : link}</li>;
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}
function Breadcrumbs() {
  const parts = usePathname().split("/").filter(Boolean).slice(1);
  const crumbs = parts.map((part, i) => ({ label: /^[0-9a-f-]{36}$/.test(part) ? "Details" : humanize(part.replaceAll("-", "_")), href: `/app/${parts.slice(0, i + 1).join("/")}` }));
  return (
    <nav aria-label="Breadcrumb" className="min-w-0 flex-1">
      <ol className="flex items-center gap-1 text-sm text-muted-foreground">
        <li>{crumbs.length ? <Link href="/app" className="hover:text-foreground">Home</Link> : <span aria-current="page" className="text-foreground">Home</span>}</li>
        {crumbs.map((c, i) => (
          <li key={c.href} className="flex min-w-0 items-center gap-1">
            <ChevronRight aria-hidden className="size-3.5 shrink-0" />
            {i === crumbs.length - 1 ? <span aria-current="page" className="truncate text-foreground">{c.label}</span> : <Link href={c.href} className="truncate hover:text-foreground">{c.label}</Link>}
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
      <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label="Account menu" className="rounded-full" />}>
        <Avatar className="size-7"><AvatarFallback className="bg-accent text-xs font-medium text-accent-foreground">{initials(user.name)}</AvatarFallback></Avatar>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuGroup>
          <DropdownMenuLabel className="font-normal">
            <span className="block truncate text-sm font-medium text-foreground">{user.name}</span>
            <span className="block truncate text-xs text-muted-foreground">{user.email}</span>
            <span className="block truncate text-xs text-muted-foreground">{roles.map((r) => r.name).join(", ")}</span>
          </DropdownMenuLabel>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem render={<Link href="/app/account" />}><UserRound /> Account and security</DropdownMenuItem>
        <DropdownMenuItem onClick={() => void signOut().catch((e: unknown) => toast.error(messageOf(e)))}><LogOut /> Sign out</DropdownMenuItem>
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
      <a href="#content" className="sr-only z-50 rounded-md bg-primary px-3 py-2 text-sm text-primary-foreground focus:not-sr-only focus:fixed focus:top-2 focus:left-2">Skip to content</a>
      <motion.aside initial={false} animate={{ width: collapsed ? 56 : 224 }} transition={{ duration: 0.18, ease: "easeOut" }} className="sticky top-0 hidden h-dvh shrink-0 flex-col overflow-hidden border-r bg-sidebar md:flex">
        <Brand collapsed={collapsed} />
        <NavLinks collapsed={collapsed} />
      </motion.aside>
      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetContent side="left" className="w-64 gap-0 p-0">
          <SheetTitle className="sr-only">Navigation</SheetTitle>
          <Brand />
          <NavLinks onNavigate={() => setMobileOpen(false)} />
        </SheetContent>
      </Sheet>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-13 items-center gap-2 border-b bg-card px-3 md:px-4">
          <Button variant="ghost" size="icon" className="md:hidden" aria-label="Open navigation" onClick={() => setMobileOpen(true)}><Menu /></Button>
          <Button variant="ghost" size="icon" className="hidden md:inline-flex" aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"} aria-expanded={!collapsed} onClick={() => setCollapsed(!collapsed)}><PanelLeft /></Button>
          <Breadcrumbs />
          <NotificationBell />
          <ProfileMenu />
        </header>
        <motion.main id="content" tabIndex={-1} key={pathname} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.16 }} className="min-w-0 flex-1 p-3 outline-none md:p-5">
          {children}
        </motion.main>
      </div>
    </div>
  );
}
