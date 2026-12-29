"use client";
import { useQuery } from "@tanstack/react-query";
import { BookMarked, BookUser, Bus, CalendarCheck2, GraduationCap, Wallet } from "lucide-react";
import { AttendanceByClassChart, AttendanceDonut, ClassDistributionChart, FeeCollectionChart } from "@/components/dashboard/charts";
import { FormSkeleton } from "@/components/feedback/loaders";
import { ErrorState } from "@/components/feedback/states";
import { api } from "@/lib/api";
import { formatMoney, shortMoney } from "@/lib/format";
import { useSession } from "@/lib/session";
import { Figure, Nothing, Notices, Widget, type Notice } from "./widgets";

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
  if (!o) return <FormSkeleton rows={6} />;
  const short = (v: string) => shortMoney(v, school?.currency, school?.locale);
  const full = (v: string) => formatMoney(v, school?.currency, school?.locale);
  const { people, attendanceToday: day, fees, library, transport } = o;
  const figures = [
    people && can("student.view") && <Figure key="students" label="Active students" value={people.students.toLocaleString("en-IN")} hint={`${people.pendingAdmissions} admissions in progress`} href="/app/students" icon={GraduationCap} />,
    people && can(["employee.view", "teacher.view"]) && <Figure key="staff" label="Active staff" value={people.staff.toLocaleString("en-IN")} hint={`${people.pendingLeaves} leave requests waiting`} href="/app/staff" icon={BookUser} />,
    day && !compact && <Figure key="attendance" label="Attendance today" value={day.rate === null ? "–" : `${Math.round(day.rate)}%`} hint={day.marked ? `${day.marked} students marked` : "Not marked yet"} href="/app/attendance" icon={CalendarCheck2} />,
    fees && <Figure key="fees" label="Collected this month" value={short(fees.collectedMonth)} hint={Number(fees.overdue) ? `${short(fees.overdue)} overdue` : "Nothing overdue"} alert={Number(fees.overdue) > 0} href="/app/fees/invoices" icon={Wallet} />,
    library && <Figure key="library" label="Library books issued" value={String(library.issued)} hint={library.overdue ? `${library.overdue} overdue` : `${library.totalCopies} copies in all`} alert={library.overdue > 0} href="/app/library/issues" icon={BookMarked} />,
    transport && <Figure key="transport" label="Students on the bus" value={String(transport.riders)} hint={`${transport.routes} routes, ${transport.vehicles} vehicles`} href="/app/transport" icon={Bus} />,
  ].filter(Boolean);
  const wide = financial ? "lg:col-span-2" : undefined;
  return (
    <>
      {figures.length > 0 && <section aria-label="Key figures" className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3 2xl:grid-cols-6">{figures}</section>}
      <div className="grid gap-4 lg:grid-cols-3">
        {financial && (
          <Widget title="Fee collection" description="Received each month, refunds taken off" href="/app/reports" link="Report" className={wide}>
            {financial.byMonth.length ? <FeeCollectionChart data={financial.byMonth} currency={school?.currency} locale={school?.locale} /> : <Nothing>No payments yet.</Nothing>}
            <dl className="mt-3 grid grid-cols-1 gap-3 border-t pt-3 text-sm sm:grid-cols-3">{([["Billed", financial.totals.billed], ["Collected", financial.totals.paid], ["Overdue", financial.totals.overdue]] as const).map(([k, v]) => <div key={k} className="flex justify-between gap-2 sm:block"><dt className="text-xs text-muted-foreground">{k}</dt><dd className="font-semibold tabular-nums">{full(v)}</dd></div>)}</dl>
          </Widget>
        )}
        {day && !compact && <Widget title="Attendance today" href="/app/attendance"><AttendanceDonut {...day} /></Widget>}
        {admin && admin.studentsByClass.length > 0 && (
          <Widget title="Students by class" className="lg:col-span-2" href="/app/reports" link="Report">
            <p className="mb-1 flex gap-4 text-xs text-muted-foreground"><span className="inline-flex items-center gap-1.5"><span aria-hidden className="size-2 rounded-full bg-chart-1" /> Male</span><span className="inline-flex items-center gap-1.5"><span aria-hidden className="size-2 rounded-full bg-chart-4" /> Female</span></p>
            <ClassDistributionChart data={admin.studentsByClass} />
          </Widget>
        )}
        {academic && academic.attendanceByClass.length > 0 && <Widget title="Attendance by class" description="Average this session" href="/app/reports" link="Report"><AttendanceByClassChart data={academic.attendanceByClass} /></Widget>}
        <Notices notices={notices} className={figures.length === 0 ? "lg:col-span-2" : undefined} />
      </div>
    </>
  );
}
