"use client";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Rocket } from "lucide-react";
import Link from "next/link";
import { FormSkeleton } from "@/components/feedback/loaders";
import { ErrorState } from "@/components/feedback/states";
import { schoolNavigation, visibleNavigation } from "@/components/layout/navigation";
import { api } from "@/lib/api";
import { formatDate, localToday } from "@/lib/format";
import { useSession } from "@/lib/session";
import { FamilyDashboard, type ChildCard } from "./family-dashboard";
import { PlatformDashboard } from "./platform-dashboard";
import { SchoolDashboard } from "./school-dashboard";
import { TeacherDashboard, type Teaching } from "./teacher-dashboard";
import { Notices, Widget, type Notice } from "./widgets";

interface HomeData { today: string; notices: Notice[]; children: ChildCard[] | null; teaching: Teaching | null }

function Greeting({ today, detail }: { today: string; detail: string }) {
  const { user } = useSession();
  return (
    <section className="brand-gradient relative overflow-hidden rounded-xl px-5 py-4 text-white sm:px-6 sm:py-5">
      <div aria-hidden className="auth-grid-pattern pointer-events-none absolute inset-0 opacity-60" />
      <div className="relative flex flex-wrap items-end justify-between gap-x-6 gap-y-1"><div className="min-w-0"><h1 className="truncate text-xl font-semibold tracking-tight">Welcome, {user.name}</h1><p className="text-sm text-white/85">{detail}</p></div><p className="text-sm text-white/85">{today}</p></div>
    </section>
  );
}
const SetupReminder = () => (
  <Link href="/app/setup" className="erp-card flex flex-wrap items-center justify-between gap-3 rounded-xl px-4 py-3 text-sm outline-none transition-colors hover:border-primary/40 focus-visible:ring-2 focus-visible:ring-ring">
    <span className="flex items-center gap-3"><Rocket aria-hidden className="size-5 text-primary" /><span><span className="block font-medium">Finish setting up your school</span><span className="text-muted-foreground">Add your session, classes and subjects to start working.</span></span></span>
    <span className="inline-flex items-center gap-1 text-sm font-medium text-primary">Continue setup <ArrowRight aria-hidden className="size-4" /></span>
  </Link>
);
/** For staff without figures of their own, so the first page is still useful. */
function Shortcuts() {
  const { can } = useSession();
  const items = visibleNavigation(schoolNavigation, can).flatMap((g) => g.items).filter((i) => i.href !== "/app").slice(0, 9);
  return <Widget title="Shortcuts"><ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{items.map((i) => <li key={i.href}><Link href={i.href} className="flex items-center gap-3 rounded-lg border px-3 py-2.5 text-sm font-medium outline-none transition-colors hover:border-primary/40 hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"><i.icon aria-hidden className="size-4 text-primary" />{i.label}</Link></li>)}</ul></Widget>;
}
function SchoolHome() {
  const { school, user, can } = useSession();
  const { data, error, refetch } = useQuery({ queryKey: ["home"], queryFn: () => api.get<HomeData>("/home") });
  const runs = user.userType === "staff" && can(["reports.view", "reports.financial", "reports.administrative", "fee.collect", "student.view_all", "attendance.view_all", "library.issue", "library.manage", "transport.manage"]);
  return (
    <>
      <Greeting today={formatDate(data?.today ?? localToday(), school?.locale)} detail={data?.children?.length === 1 && user.userType === "student" ? data.children[0]!.section : (school?.name ?? "")} />
      {school && !school.onboarded && can("school.update") && <SetupReminder />}
      {error ? <ErrorState error={error} onRetry={() => void refetch()} /> : !data ? <FormSkeleton rows={6} /> : data.children ? <FamilyDashboard cards={data.children} notices={data.notices} today={data.today} /> : (
        <>
          {data.teaching && <TeacherDashboard teaching={data.teaching} />}
          {runs ? <SchoolDashboard notices={data.notices} compact={Boolean(data.teaching)} /> : <>{!data.teaching && <Shortcuts />}<Notices notices={data.notices} /></>}
        </>
      )}
    </>
  );
}
export function Home() {
  const { user } = useSession();
  return <div className="space-y-4">{user.userType === "platform" ? <><Greeting today={formatDate(localToday())} detail="Schools, applications and subscriptions" /><PlatformDashboard /></> : <SchoolHome />}</div>;
}
