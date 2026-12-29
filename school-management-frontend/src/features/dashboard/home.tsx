"use client";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, ClipboardCheck, HandCoins, Inbox, Rocket, UserPlus, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { DashboardSkeleton } from "@/components/feedback/loaders";
import { ErrorState } from "@/components/feedback/states";
import { schoolNavigation, visibleNavigation } from "@/components/layout/navigation";
import { Reveal } from "@/components/visual/reveal";
import { SchoolArt } from "@/components/visual/school-art";
import { api } from "@/lib/api";
import { localToday } from "@/lib/format";
import { useSession } from "@/lib/session";
import { cn } from "@/lib/utils";
import { FamilyDashboard, type ChildCard } from "./family-dashboard";
import { PlatformDashboard } from "./platform-dashboard";
import { SchoolDashboard } from "./school-dashboard";
import { TeacherDashboard, type Teaching } from "./teacher-dashboard";
import { Notices, Widget, type Notice } from "./widgets";

interface HomeData { today: string; notices: Notice[]; children: ChildCard[] | null; teaching: Teaching | null }

const quick: { label: string; href: string; icon: LucideIcon; permission: string }[] = [
  { label: "Register a student", href: "/app/students/new", icon: UserPlus, permission: "student.create" },
  { label: "Take attendance", href: "/app/attendance", icon: ClipboardCheck, permission: "attendance.mark" },
  { label: "Receive a payment", href: "/app/fees/collect", icon: HandCoins, permission: "fee.collect" },
  { label: "Review applications", href: "/app/platform/applications", icon: Inbox, permission: "platform.registrations.view" },
];
const longDate = (date: string, locale = "en-IN") => new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));
function Greeting({ today, detail }: { today: string; detail: string }) {
  const { user, school, can } = useSession();
  const actions = quick.filter((q) => can(q.permission));
  return (
    <section className="brand-gradient on-ink relative overflow-hidden rounded-2xl text-white">
      <div aria-hidden className="squared pointer-events-none absolute inset-0" />
      <SchoolArt x={0.2} scale={1.12} full className="absolute inset-y-0 right-0 hidden w-[44%] lg:block" />
      <Reveal className="relative px-5 py-6 sm:px-7 sm:py-7 lg:max-w-[60%]">
        <p className="text-sm font-medium text-marigold">{longDate(today, school?.locale)}</p>
        <h1 className="mt-1 text-2xl font-semibold text-balance sm:text-[1.9rem] sm:leading-tight">Welcome, {user.name}</h1>
        <p className="mt-1 text-sm text-white/85">{detail}</p>
        {actions.length > 0 && <ul className="mt-5 flex flex-wrap gap-2">{actions.map((a, i) => <li key={a.href}><Link href={a.href} className={cn("inline-flex h-9 items-center gap-2 rounded-lg px-3.5 text-sm font-semibold outline-none transition-all duration-200 hover:-translate-y-0.5 focus-visible:ring-2 focus-visible:ring-white", i === 0 ? "bg-marigold text-[#16214d] hover:bg-[#ffbd24]" : "bg-white/12 text-white ring-1 ring-white/20 hover:bg-white/20")}><a.icon aria-hidden className="size-4" />{a.label}</Link></li>)}</ul>}
      </Reveal>
    </section>
  );
}
const SetupReminder = () => (
  <Link href="/app/setup" className="erp-card-interactive flex flex-wrap items-center justify-between gap-3 rounded-xl px-4 py-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring">
    <span className="flex items-center gap-3"><span aria-hidden className="flex size-9 items-center justify-center rounded-lg bg-marigold text-[#16214d]"><Rocket className="size-4.5" /></span><span><span className="block font-medium">Finish setting up your school</span><span className="text-muted-foreground">Add your session, classes and subjects to start working.</span></span></span>
    <span className="inline-flex items-center gap-1 text-sm font-medium text-primary">Continue setup <ArrowRight aria-hidden className="size-4" /></span>
  </Link>
);
/** For staff without figures of their own, so the first page is still useful. */
function Shortcuts() {
  const { can } = useSession();
  const items = visibleNavigation(schoolNavigation, can).flatMap((g) => g.items.map((i) => ({ ...i, area: g.area }))).filter((i) => i.href !== "/app").slice(0, 9);
  return <Widget title="Shortcuts"><ul className="stagger grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">{items.map((i) => <li key={i.href} data-area={i.area}><Link href={i.href} className="erp-card-interactive flex items-center gap-3 rounded-xl px-3 py-3 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring"><span aria-hidden className="flex size-9 items-center justify-center rounded-lg bg-area/12 text-area"><i.icon className="size-4.5" /></span>{i.label}</Link></li>)}</ul></Widget>;
}
function SchoolHome() {
  const { school, user, can } = useSession();
  const { data, error, refetch } = useQuery({ queryKey: ["home"], queryFn: () => api.get<HomeData>("/home") });
  const runs = user.userType === "staff" && can(["reports.view", "reports.financial", "reports.administrative", "fee.collect", "student.view_all", "attendance.view_all", "library.issue", "library.manage", "transport.manage"]);
  // Every member of staff gets a teaching summary. For office staff it is empty, and the school figures say more.
  const teaching = data?.teaching && (!runs || Object.values(data.teaching).some((list: unknown[]) => list.length > 0)) ? data.teaching : null;
  return (
    <>
      <Greeting today={data?.today ?? localToday()} detail={data?.children?.length === 1 && user.userType === "student" ? data.children[0]!.section : (school?.name ?? "")} />
      {school && !school.onboarded && can("school.update") && <SetupReminder />}
      {error ? <ErrorState error={error} onRetry={() => void refetch()} /> : !data ? <DashboardSkeleton /> : data.children ? <FamilyDashboard cards={data.children} notices={data.notices} today={data.today} /> : (
        <>
          {teaching && <TeacherDashboard teaching={teaching} notices={data.notices} />}
          {runs ? <SchoolDashboard notices={data.notices} compact={Boolean(teaching)} /> : !teaching && <><Shortcuts /><Notices notices={data.notices} /></>}
        </>
      )}
    </>
  );
}
export function Home() {
  const { user } = useSession();
  return <div className="space-y-4">{user.userType === "platform" ? <><Greeting today={localToday()} detail="Schools, applications and subscriptions" /><PlatformDashboard /></> : <SchoolHome />}</div>;
}
