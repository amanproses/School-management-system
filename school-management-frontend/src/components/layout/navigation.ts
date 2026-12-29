import { Award, BadgePercent, BarChart3, BookMarked, BookOpen, BookUser, Briefcase, Building2, Bus, CalendarCheck, CalendarDays, CalendarOff, CalendarRange, ClipboardCheck, ClipboardList, Clock, CreditCard, DoorOpen, FileText, GraduationCap, HandCoins, HeartHandshake, IdCard, Inbox, LayoutDashboard, Layers, Library, Megaphone, NotebookPen, PenLine, Presentation, ReceiptText, Rocket, Route, School, Settings, ShieldCheck, SlidersHorizontal, Tags, UserCog, UserPlus, Users, Wallet, type LucideIcon } from "lucide-react";

export interface NavItem { label: string; href: string; icon: LucideIcon; permission?: string | readonly string[] }
/** Parts of the school that have a colour of their own. The colours are in globals.css. */
export type Area = "home" | "people" | "classroom" | "exams" | "academics" | "fees" | "campus" | "admin";
export interface NavGroup { label?: string; area: Area; items: NavItem[] }

/** Only screens that exist are listed. Each module adds its entry when it lands. */
export const schoolNavigation: NavGroup[] = [
  { area: "home", items: [{ label: "Dashboard", href: "/app", icon: LayoutDashboard }] },
  {
    label: "People",
    area: "people",
    items: [
      { label: "Students", href: "/app/students", icon: GraduationCap, permission: "student.view" },
      { label: "Admissions", href: "/app/admissions", icon: UserPlus, permission: "admission.view" },
      { label: "Parents", href: "/app/parents", icon: HeartHandshake, permission: ["parent.view", "parent.manage"] },
      { label: "Staff", href: "/app/staff", icon: BookUser, permission: ["employee.view", "teacher.view"] },
      { label: "Teaching", href: "/app/staff/assignments", icon: Presentation, permission: "teacher.view" },
      { label: "Staff attendance", href: "/app/staff/attendance", icon: CalendarCheck, permission: ["employee_attendance.view", "employee_attendance.mark"] },
      { label: "Leave", href: "/app/leave", icon: CalendarOff, permission: ["leave.apply", "leave.view"] },
    ],
  },
  {
    label: "Classroom",
    area: "classroom",
    items: [
      { label: "Attendance", href: "/app/attendance", icon: ClipboardCheck, permission: ["attendance.view", "attendance.mark"] },
      { label: "Timetable", href: "/app/timetable", icon: Clock, permission: "timetable.view" },
      { label: "Homework", href: "/app/homework", icon: NotebookPen, permission: "homework.view" },
    ],
  },
  {
    label: "Examinations",
    area: "exams",
    items: [
      { label: "Examinations", href: "/app/exams", icon: CalendarRange, permission: "exam.view" },
      { label: "Marks", href: "/app/exams/marks", icon: PenLine, permission: ["exam.marks.enter", "exam.view_all"] },
      { label: "Results", href: "/app/exams/results", icon: Award, permission: "exam.view" },
      { label: "Exam settings", href: "/app/exams/setup", icon: SlidersHorizontal, permission: "exam.create" },
    ],
  },
  {
    label: "Academics",
    area: "academics",
    items: [
      { label: "Sessions", href: "/app/academics/sessions", icon: CalendarDays, permission: "academic.view" },
      { label: "Classes", href: "/app/academics/classes", icon: Building2, permission: "academic.view" },
      { label: "Sections", href: "/app/academics/sections", icon: Layers, permission: "academic.view" },
      { label: "Subjects", href: "/app/academics/subjects", icon: BookOpen, permission: "academic.view" },
      { label: "Rooms", href: "/app/academics/rooms", icon: DoorOpen, permission: "academic.manage" },
    ],
  },
  {
    label: "Fees",
    area: "fees",
    items: [
      { label: "Collect fees", href: "/app/fees/collect", icon: HandCoins, permission: "fee.collect" },
      { label: "Fees and invoices", href: "/app/fees/invoices", icon: ReceiptText, permission: "fee.view" },
      { label: "Payments", href: "/app/fees/payments", icon: CreditCard, permission: ["fee.collect", "fee.refund"] },
      { label: "Discounts", href: "/app/fees/discounts", icon: BadgePercent, permission: "fee.discount" },
      { label: "Fee categories", href: "/app/fees/categories", icon: Tags, permission: "fee.create" },
      { label: "Fee structures", href: "/app/fees/structures", icon: Wallet, permission: ["fee.create", "fee.collect"] },
    ],
  },
  {
    label: "Campus",
    area: "campus",
    items: [
      { label: "Library", href: "/app/library", icon: Library, permission: "library.view" },
      { label: "Issued books", href: "/app/library/issues", icon: BookMarked, permission: ["library.issue", "library.view"] },
      { label: "Transport", href: "/app/transport", icon: Bus, permission: "transport.view" },
      { label: "Routes & stops", href: "/app/transport/routes", icon: Route, permission: "transport.manage" },
      { label: "Announcements", href: "/app/announcements", icon: Megaphone, permission: "announcement.view" },
      { label: "Reports", href: "/app/reports", icon: BarChart3, permission: ["reports.view", "reports.financial", "reports.administrative"] },
    ],
  },
  {
    label: "Administration",
    area: "admin",
    items: [
      { label: "School profile", href: "/app/school", icon: School, permission: "school.view" },
      { label: "Departments", href: "/app/academics/departments", icon: Briefcase, permission: "academic.manage" },
      { label: "Designations", href: "/app/academics/designations", icon: IdCard, permission: "academic.manage" },
      { label: "Users", href: "/app/users", icon: Users, permission: "user.view" },
      { label: "Roles", href: "/app/roles", icon: ShieldCheck, permission: "role.view" },
      { label: "Audit log", href: "/app/audit", icon: ClipboardList, permission: "audit.view" },
    ],
  },
];
export const platformNavigation: NavGroup[] = [
  { area: "home", items: [{ label: "Dashboard", href: "/app", icon: LayoutDashboard }] },
  {
    label: "Schools",
    area: "people",
    items: [
      { label: "Applications", href: "/app/platform/applications", icon: Inbox, permission: "platform.registrations.view" },
      { label: "Schools", href: "/app/platform/schools", icon: School, permission: "platform.schools.view" },
      { label: "Plans", href: "/app/platform/plans", icon: FileText, permission: "platform.plans.view" },
    ],
  },
  {
    label: "Platform",
    area: "admin",
    items: [
      { label: "Platform users", href: "/app/platform/users", icon: Users, permission: "platform.users.view" },
      { label: "Audit log", href: "/app/platform/audit", icon: ClipboardList, permission: "platform.audit.view" },
      { label: "Settings", href: "/app/platform/settings", icon: Settings, permission: "platform.settings.manage" },
    ],
  },
];

const elsewhere: Record<string, { area: Area; icon: LucideIcon }> = { "/app/account": { area: "admin", icon: UserCog }, "/app/setup": { area: "admin", icon: Rocket } };
/** The closest menu entry at or above an address. Some screens sit below another one, such as /app/exams/marks. */
export function closestHref(hrefs: string[], pathname: string) {
  return hrefs.filter((h) => pathname === h || (h !== "/app" && pathname.startsWith(`${h}/`))).sort((a, b) => b.length - a.length)[0];
}
/** The colour and icon that belong to an address. */
export function placeOf(pathname: string | null): { area: Area; icon: LucideIcon } {
  if (pathname && elsewhere[pathname]) return elsewhere[pathname];
  const items = [...schoolNavigation, ...platformNavigation].flatMap((g) => g.items.map((i) => ({ href: i.href, icon: i.icon, area: g.area })));
  const href = closestHref(items.map((i) => i.href), pathname ?? "/app");
  return items.find((i) => i.href === href) ?? { area: "home", icon: LayoutDashboard };
}

export function visibleNavigation(groups: NavGroup[], can: (p: NavItem["permission"]) => boolean): NavGroup[] {
  return groups.map((g) => ({ ...g, items: g.items.filter((i) => can(i.permission)) })).filter((g) => g.items.length > 0);
}
