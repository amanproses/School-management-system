"use client";
import { useQuery } from "@tanstack/react-query";
import { BarChart3, BookMarked, BookUser, Bus, CalendarCheck2, GraduationCap, Wallet } from "lucide-react";
import { AttendanceByClass, AttendanceDonut, ClassDistributionChart, FeeCollectionChart } from "@/components/dashboard/charts";
import { DashboardSkeleton } from "@/components/feedback/loaders";
import { ErrorState } from "@/components/feedback/states";
import { SplitBar, Stat, StatRow } from "@/components/visual/figures";
import { api } from "@/lib/api";
import { formatMoney, shortMoney } from "@/lib/format";
import { useSession } from "@/lib/session";
import { cn } from "@/lib/utils";
import { Nothing, Notices, Widget, type Notice } from "./widgets";

interface Overview {
  people?: { students: number; staff: number; pendingAdmissions: number; pendingLeaves: number };
  attendanceToday?: { marked: number; present: number; absent: number; leave: number; rate: number | null };
  fees?: { outstanding: string; overdue: string; collectedMonth: string; collectedToday: string };
  library?: { totalCopies: number; issued: number; overdue: number };
  transport?: { vehicles: number; routes: number; riders: number };
}
interface Financial { totals: { billed: string; paid: string; balance: string; overdue: string }; byMonth: { month: string; total: string }[] }
interface Academic { attendanceByClass: { className: string; rate: number }[] }
interface Admin { studentsByClass: { className: string; total: number; male: number; female: number }[] }

/** For people who run the school. Every figure appears only with the permission behind it. */
export function SchoolDashboard({ notices, compact }: { notices: Notice[]; /** Leaves out what a teacher already sees above */ compact?: boolean }) {
  const { school, can } = useSession();
  const { data: o, error, refetch } = useQuery({ queryKey: ["reports-overview"], queryFn: () => api.get<Overview>("/reports/overview") });
  const { data: financial } = useQuery({ queryKey: ["report", "financial"], enabled: can("reports.financial"), queryFn: () => api.get<Financial>("/reports/financial") });
  const { data: academic } = useQuery({ queryKey: ["report", "academic"], enabled: !compact && can("reports.view"), queryFn: () => api.get<Academic>("/reports/academic") });
  const { data: admin } = useQuery({ queryKey: ["report", "administrative"], enabled: can("reports.administrative"), queryFn: () => api.get<Admin>("/reports/administrative") });
  if (error) return <ErrorState error={error} onRetry={() => void refetch()} />;
  if (!o) return <DashboardSkeleton />;
  const short = (v: string) => shortMoney(v, school?.currency, school?.locale);
  const full = (v: string) => formatMoney(v, school?.currency, school?.locale);
  const { people, attendanceToday: day, fees, library, transport } = o;
  const waiting = (n: number, one: string, many: string) => (n ? `${n} ${n === 1 ? one : many}` : undefined);
  const figures = [
    people && can("student.view") && <Stat key="students" area="people" label="Active students" value={people.students.toLocaleString("en-IN")} hint={waiting(people.pendingAdmissions, "admission in progress", "admissions in progress") ?? "No admissions waiting"} href="/app/students" icon={GraduationCap} />,
    people && can(["employee.view", "teacher.view"]) && <Stat key="staff" area="academics" label="Active staff" value={people.staff.toLocaleString("en-IN")} hint={waiting(people.pendingLeaves, "leave request waiting", "leave requests waiting") ?? "No leave requests"} href="/app/staff" icon={BookUser} />,
    day && !compact && <Stat key="attendance" area="classroom" label="Attendance today" value={day.rate === null ? "–" : `${Math.round(day.rate)}%`} hint={day.marked ? `${day.marked} students marked` : "Not marked yet"} href="/app/attendance" icon={CalendarCheck2} />,
    fees && <Stat key="fees" area="fees" label="Collected this month" value={short(fees.collectedMonth)} hint={Number(fees.overdue) ? `${short(fees.overdue)} overdue` : "Nothing overdue"} alert={Number(fees.overdue) > 0} href="/app/fees/invoices" icon={Wallet} />,
    library && <Stat key="library" area="exams" label="Library books issued" value={String(library.issued)} hint={library.overdue ? `${library.overdue} overdue` : `${library.totalCopies} copies in all`} alert={library.overdue > 0} href="/app/library/issues" icon={BookMarked} />,
    transport && <Stat key="transport" area="campus" label="Students on the bus" value={String(transport.riders)} hint={`${transport.routes} routes, ${transport.vehicles} vehicles`} href="/app/transport" icon={Bus} />,
  ].filter(Boolean);
  const totals = financial?.totals;
  const main = [
    financial && totals && (
      <Widget key="fees" title="Fee collection" description="Received each month, refunds taken off" area="fees" icon={Wallet} href="/app/reports" link="Report">
        {financial.byMonth.length ? <FeeCollectionChart data={financial.byMonth} currency={school?.currency} locale={school?.locale} /> : <Nothing>No payments yet.</Nothing>}
        <div className="mt-4 border-t pt-4">
          <p className="mb-2.5 flex flex-wrap items-baseline justify-between gap-x-4 text-sm"><span className="text-muted-foreground">Billed this session</span><span className="font-semibold tabular-nums">{full(totals.billed)}</span></p>
          <SplitBar label="Billed fees" parts={[
            { name: "Collected", value: Number(totals.paid), text: full(totals.paid), color: "var(--success)" },
            { name: "Not due yet", value: Math.max(0, Number(totals.balance) - Number(totals.overdue)), text: full(String(Math.max(0, Number(totals.balance) - Number(totals.overdue)))), color: "var(--marigold)" },
            { name: "Overdue", value: Number(totals.overdue), text: full(totals.overdue), color: "var(--destructive)" },
          ]} />
        </div>
      </Widget>
    ),
    admin && admin.studentsByClass.length > 0 && <Widget key="classes" title="Students by class" area="people" icon={GraduationCap} href="/app/reports" link="Report"><ClassDistributionChart data={admin.studentsByClass} /></Widget>,
  ].filter(Boolean);
  const side = [
    day && !compact && <Widget key="today" title="Attendance today" area="classroom" icon={CalendarCheck2} href="/app/attendance"><AttendanceDonut {...day} /></Widget>,
    academic && academic.attendanceByClass.length > 0 && <Widget key="average" title="Attendance by class" description="Average this session" area="classroom" icon={BarChart3} href="/app/reports" link="Report"><AttendanceByClass data={academic.attendanceByClass} /></Widget>,
    !compact && <Notices key="notices" notices={notices} />,
  ].filter(Boolean);
  return (
    <>
      {figures.length > 0 && <StatRow className={cn("sm:grid-cols-3 lg:grid-cols-3", figures.length === 2 && "sm:grid-cols-2 lg:grid-cols-2", figures.length === 4 && "sm:grid-cols-2 lg:grid-cols-4", figures.length > 4 && "2xl:grid-cols-6")}>{figures}</StatRow>}
      {main.length > 0
        ? side.length > 0 ? <div className="grid items-start gap-4 lg:grid-cols-3"><div className="stagger space-y-4 lg:col-span-2">{main}</div><div className="stagger space-y-4">{side}</div></div>
          : <div className={cn("stagger grid items-start gap-4", main.length > 1 && "lg:grid-cols-2")}>{main}</div>
        : <div className="stagger grid items-start gap-4 lg:grid-cols-2">{side}</div>}
    </>
  );
}
