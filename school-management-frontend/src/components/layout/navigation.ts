import { Building2, ClipboardList, LayoutDashboard, ShieldCheck, Users, type LucideIcon } from "lucide-react";

export interface NavItem { label: string; href: string; icon: LucideIcon; permission?: string | readonly string[] }
export interface NavGroup { label?: string; items: NavItem[] }

/** Only screens that exist are listed. Each module adds its entry when it lands. */
export const schoolNavigation: NavGroup[] = [
  { items: [{ label: "Dashboard", href: "/app", icon: LayoutDashboard }] },
  {
    label: "Administration",
    items: [
      { label: "Users", href: "/app/users", icon: Users, permission: "user.view" },
      { label: "Roles", href: "/app/roles", icon: ShieldCheck, permission: "role.view" },
      { label: "Audit log", href: "/app/audit", icon: ClipboardList, permission: "audit.view" },
    ],
  },
];
export const platformNavigation: NavGroup[] = [{ items: [{ label: "Dashboard", href: "/app", icon: Building2 }] }];

export function visibleNavigation(groups: NavGroup[], can: (p: NavItem["permission"]) => boolean): NavGroup[] {
  return groups.map((g) => ({ ...g, items: g.items.filter((i) => can(i.permission)) })).filter((g) => g.items.length > 0);
}
