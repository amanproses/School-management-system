import { BadgePercent, BookOpen, BookUser, Briefcase, Building2, CalendarCheck, CalendarDays, CalendarOff, ClipboardCheck, ClipboardList, Clock, CreditCard, DoorOpen, FileText, GraduationCap, HandCoins, HeartHandshake, IdCard, Inbox, LayoutDashboard, Layers, NotebookPen, Presentation, ReceiptText, School, Settings, ShieldCheck, Tags, UserPlus, Users, Wallet, type LucideIcon } from "lucide-react";

export interface NavItem { label: string; href: string; icon: LucideIcon; permission?: string | readonly string[] }
export interface NavGroup { label?: string; items: NavItem[] }

/** Only screens that exist are listed. Each module adds its entry when it lands. */
export const schoolNavigation: NavGroup[] = [
  { items: [{ label: "Dashboard", href: "/app", icon: LayoutDashboard }] },
  {
    label: "People",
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
    items: [
      { label: "Attendance", href: "/app/attendance", icon: ClipboardCheck, permission: ["attendance.view", "attendance.mark"] },
      { label: "Timetable", href: "/app/timetable", icon: Clock, permission: "timetable.view" },
      { label: "Homework", href: "/app/homework", icon: NotebookPen, permission: "homework.view" },
    ],
  },
  {
    label: "Academics",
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
    label: "Administration",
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
  { items: [{ label: "Dashboard", href: "/app", icon: LayoutDashboard }] },
  {
    label: "Schools",
    items: [
      { label: "Applications", href: "/app/platform/applications", icon: Inbox, permission: "platform.registrations.view" },
      { label: "Schools", href: "/app/platform/schools", icon: School, permission: "platform.schools.view" },
      { label: "Plans", href: "/app/platform/plans", icon: FileText, permission: "platform.plans.view" },
    ],
  },
  {
    label: "Platform",
    items: [
      { label: "Platform users", href: "/app/platform/users", icon: Users, permission: "platform.users.view" },
      { label: "Audit log", href: "/app/platform/audit", icon: ClipboardList, permission: "platform.audit.view" },
      { label: "Settings", href: "/app/platform/settings", icon: Settings, permission: "platform.settings.manage" },
    ],
  },
];

export function visibleNavigation(groups: NavGroup[], can: (p: NavItem["permission"]) => boolean): NavGroup[] {
  return groups.map((g) => ({ ...g, items: g.items.filter((i) => can(i.permission)) })).filter((g) => g.items.length > 0);
}
