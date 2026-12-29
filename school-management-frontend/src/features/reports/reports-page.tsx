"use client";
import { useQuery } from "@tanstack/react-query";
import { Award, BookMarked, BookUser, Building2, Bus, CalendarCheck2, ChartNoAxesColumn, CircleAlert, CreditCard, Download, FileText, GraduationCap, Hourglass, NotebookPen, ReceiptText, UserPlus, Wallet } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { ClassDistributionChart, FeeCollectionChart } from "@/components/dashboard/charts";
import { DashboardSkeleton } from "@/components/feedback/loaders";
import { ErrorState } from "@/components/feedback/states";
import { PageHeader } from "@/components/layout/page";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Meter, MeterList, share, Stat, StatRow } from "@/components/visual/figures";
import { Panel } from "@/features/records/panels";
import { formatMoney, humanize } from "@/lib/format";
import { api, messageOf } from "@/lib/api";
import { useSession } from "@/lib/session";

interface AcademicData {
  attendanceByClass: { className: string; marked: number; present: number; absent: number; late: number; halfDay: number; rate: number }[];
  examPerformance: { examName: string; students: number; avgPercentage: number; passCount: number; failCount: number; passRate: number }[];
  summary: { homeworkTotal: number; reportCardsTotal: number };
}
interface FinancialData {
  totals: { billed: string; discount: string; paid: string; balance: string; overdue: string };
  byMethod: { method: string; count: number; total: string }[];
  byMonth: { month: string; total: string }[];
  byClass: { className: string; billed: string; paid: string; balance: string }[];
}
interface AdminData {
  studentsByClass: { className: string; total: number; male: number; female: number }[];
  staffByDepartment: { department: string; count: number }[];
  admissionsByStatus: { status: string; count: number }[];
  library: { totalCopies: number; issued: number; overdue: number };
  transport: { vehicles: number; routes: number; riders: number };
  transportByRoute: { route: string; vehicle: string | null; seats: number | null; riders: number }[];
}

const formats = [["csv", "CSV"], ["xlsx", "Excel"], ["pdf", "PDF"]] as const;
/** The server builds the file, so it holds the same figures as the screen. */
function ExportMenu({ type }: { type: string }) {
  const [busy, setBusy] = useState(false);
  const download = async (format: string) => { setBusy(true); try { await api.download(`/reports/export?type=${type}&format=${format}`); } catch (e) { toast.error(messageOf(e)); } finally { setBusy(false); } };
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button size="sm" variant="outline" disabled={busy} />}><Download /> {busy ? "Preparing" : "Export"}</DropdownMenuTrigger>
      <DropdownMenuContent align="end">{formats.map(([value, label]) => <DropdownMenuItem key={value} onClick={() => void download(value)}>{label}</DropdownMenuItem>)}</DropdownMenuContent>
    </DropdownMenu>
  );
}
const ExportBar = ({ canExport, type }: { canExport: boolean; type: string }) => canExport ? <div className="flex justify-end lg:-mt-14 lg:mb-5"><ExportMenu type={type} /></div> : null;
/** A percentage in a table, with a bar so that a column of them can be compared at a glance. */
const Rate = ({ value, low = 75 }: { value: number; /** Below this the bar turns red */ low?: number }) => <span className="flex items-center justify-end gap-3"><Meter value={Number(value)} tone={Number(value) < low ? "bad" : "area"} className="hidden w-24 flex-none xl:block" /><span className="w-13 shrink-0 text-right font-semibold tabular-nums">{value}%</span></span>;
/** The mean of some rates, each counted by the size of its group, or nothing without data. */
const weighted = (rows: { rate: number; size: number }[]) => { const size = rows.reduce((n, r) => n + Number(r.size), 0); return size ? Math.round((rows.reduce((n, r) => n + Number(r.rate) * Number(r.size), 0) / size) * 10) / 10 : null; };
function AcademicTab({ canExport }: { canExport: boolean }) {
  const { data, error, refetch } = useQuery({ queryKey: ["report", "academic"], queryFn: () => api.get<AcademicData>("/reports/academic") });
  if (error) return <ErrorState error={error} onRetry={() => void refetch()} />;
  if (!data) return <DashboardSkeleton />;
  const average = weighted(data.attendanceByClass.map((c) => ({ rate: c.rate, size: c.marked })));
  const result = weighted(data.examPerformance.map((e) => ({ rate: e.avgPercentage, size: e.students })));
  return (
    <div className="space-y-4">
      <ExportBar canExport={canExport} type="academic" />
      <StatRow className="lg:grid-cols-4">
        <Stat area="classroom" icon={CalendarCheck2} label="Average attendance" value={average === null ? "–" : `${average}%`} meter={average ?? 0} />
        <Stat area="exams" icon={Award} label="Average exam result" value={result === null ? "–" : `${result}%`} meter={result ?? 0} />
        <Stat area="academics" icon={NotebookPen} label="Homework assigned" value={String(data.summary.homeworkTotal)} />
        <Stat area="people" icon={FileText} label="Published report cards" value={String(data.summary.reportCardsTotal)} />
      </StatRow>
      {data.attendanceByClass.length > 0 && (
        <Panel title="Attendance rate by class" icon={CalendarCheck2}>
          <Table>
            <TableHeader><TableRow><TableHead className="pl-4">Class</TableHead><TableHead className="text-right">Marked</TableHead><TableHead className="text-right">Present</TableHead><TableHead className="text-right">Absent</TableHead><TableHead className="text-right">Late</TableHead><TableHead className="text-right">Half day</TableHead><TableHead className="text-right pr-4">Rate</TableHead></TableRow></TableHeader>
            <TableBody>{data.attendanceByClass.map((r) => <TableRow key={r.className}><TableCell className="pl-4 font-medium">{r.className}</TableCell><TableCell className="text-right tabular-nums">{r.marked}</TableCell><TableCell className="text-right tabular-nums">{r.present}</TableCell><TableCell className="text-right tabular-nums">{r.absent}</TableCell><TableCell className="text-right tabular-nums">{r.late}</TableCell><TableCell className="text-right tabular-nums">{r.halfDay}</TableCell><TableCell className="pr-4"><Rate value={r.rate} /></TableCell></TableRow>)}</TableBody>
          </Table>
        </Panel>
      )}
      {data.examPerformance.length > 0 && (
        <Panel title="Examination results" icon={Award}>
          <Table>
            <TableHeader><TableRow><TableHead className="pl-4">Examination</TableHead><TableHead className="text-right">Students</TableHead><TableHead className="text-right">Average</TableHead><TableHead className="text-right pr-4">Pass rate</TableHead></TableRow></TableHeader>
            <TableBody>{data.examPerformance.map((e) => <TableRow key={e.examName}><TableCell className="pl-4 font-medium">{e.examName}</TableCell><TableCell className="text-right tabular-nums">{e.students}</TableCell><TableCell><Rate value={e.avgPercentage} low={33} /></TableCell><TableCell className="pr-4"><Rate value={e.passRate} low={50} /></TableCell></TableRow>)}</TableBody>
          </Table>
        </Panel>
      )}
    </div>
  );
}

function FinancialTab({ canExport }: { canExport: boolean }) {
  const { school } = useSession();
  const { data, error, refetch } = useQuery({ queryKey: ["report", "financial"], queryFn: () => api.get<FinancialData>("/reports/financial") });
  if (error) return <ErrorState error={error} onRetry={() => void refetch()} />;
  if (!data) return <DashboardSkeleton />;
  const money = (v: string) => formatMoney(v, school?.currency, school?.locale);
  const received = data.byMethod.reduce((n, m) => n + Number(m.total), 0);
  return (
    <div className="space-y-4">
      <ExportBar canExport={canExport} type="financial" />
      <StatRow className="lg:grid-cols-4">
        <Stat area="people" icon={ReceiptText} label="Billed" value={money(data.totals.billed)} hint={Number(data.totals.discount) > 0 ? `${money(data.totals.discount)} in discounts` : "No discounts"} />
        <Stat area="fees" icon={Wallet} label="Collected" value={money(data.totals.paid)} meter={share(Number(data.totals.paid), Number(data.totals.billed))} hint={`${Math.round(share(Number(data.totals.paid), Number(data.totals.billed)))}% of what was billed`} />
        <Stat area="academics" icon={Hourglass} label="Outstanding" value={money(data.totals.balance)} hint="Still to be paid" />
        <Stat area="campus" icon={CircleAlert} label="Overdue" value={money(data.totals.overdue)} alert={Number(data.totals.overdue) > 0} hint={Number(data.totals.overdue) > 0 ? "Past its due date" : "Nothing overdue"} />
      </StatRow>
      {data.byMonth.length > 0 && (
        <Panel title="Monthly collection" icon={ChartNoAxesColumn}>
          <div className="p-4">
            <FeeCollectionChart data={data.byMonth} currency={school?.currency} locale={school?.locale} />
          </div>
        </Panel>
      )}
      <div className="grid items-start gap-4 xl:grid-cols-[1.4fr_1fr]">
        <Panel title="By class" icon={Building2}>
          <Table>
            <TableHeader><TableRow><TableHead className="pl-4">Class</TableHead><TableHead className="text-right">Billed</TableHead><TableHead className="text-right">Paid</TableHead><TableHead className="hidden text-right md:table-cell">Collected</TableHead><TableHead className="text-right pr-4">Balance</TableHead></TableRow></TableHeader>
            <TableBody>{data.byClass.map((c) => <TableRow key={c.className}><TableCell className="pl-4 font-medium">{c.className}</TableCell><TableCell className="text-right tabular-nums">{formatMoney(c.billed, school?.currency, school?.locale)}</TableCell><TableCell className="text-right tabular-nums">{formatMoney(c.paid, school?.currency, school?.locale)}</TableCell><TableCell className="hidden md:table-cell"><Rate value={Math.round(share(Number(c.paid), Number(c.billed)))} low={50} /></TableCell><TableCell className="text-right pr-4 font-semibold tabular-nums">{formatMoney(c.balance, school?.currency, school?.locale)}</TableCell></TableRow>)}</TableBody>
          </Table>
        </Panel>
        <Panel title="By payment method" icon={CreditCard}>
          <div className="p-4"><MeterList empty="No payments yet." items={data.byMethod.map((m) => ({ id: m.method, label: humanize(m.method), value: share(Number(m.total), received), text: money(m.total), note: `${m.count} ${Number(m.count) === 1 ? "payment" : "payments"}` }))} /></div>
        </Panel>
      </div>
    </div>
  );
}

function AdminTab({ canExport }: { canExport: boolean }) {
  const { data, error, refetch } = useQuery({ queryKey: ["report", "administrative"], queryFn: () => api.get<AdminData>("/reports/administrative") });
  if (error) return <ErrorState error={error} onRetry={() => void refetch()} />;
  if (!data) return <DashboardSkeleton />;
  const sum = (all: (number | string)[]) => all.reduce<number>((n, x) => n + Number(x), 0);
  const students = sum(data.studentsByClass.map((c) => c.total));
  const staff = sum(data.staffByDepartment.map((d) => d.count));
  const applications = sum(data.admissionsByStatus.map((a) => a.count));
  return (
    <div className="space-y-4">
      <ExportBar canExport={canExport} type="administrative" />
      <StatRow className="lg:grid-cols-4">
        <Stat area="people" icon={GraduationCap} label="Students enrolled" value={String(students)} hint={`${data.studentsByClass.length} classes`} />
        <Stat area="academics" icon={BookUser} label="Staff employed" value={String(staff)} hint={`${data.staffByDepartment.length} departments`} />
        <Stat area="exams" icon={BookMarked} label="Books issued" value={String(data.library.issued)} meter={share(data.library.issued, data.library.totalCopies)} alert={data.library.overdue > 0} hint={data.library.overdue > 0 ? `${data.library.overdue} overdue` : `Of ${data.library.totalCopies} copies`} />
        <Stat area="campus" icon={Bus} label="Students using transport" value={String(data.transport.riders)} hint={`${data.transport.routes} routes, ${data.transport.vehicles} vehicles`} />
      </StatRow>
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Panel title="Students by class" icon={GraduationCap}>
          <div className="px-4 pt-4"><ClassDistributionChart data={data.studentsByClass} /></div>
          <Table>
            <TableHeader><TableRow><TableHead className="pl-4">Class</TableHead><TableHead className="text-right">Total</TableHead><TableHead className="text-right">Male</TableHead><TableHead className="text-right pr-4">Female</TableHead></TableRow></TableHeader>
            <TableBody>{data.studentsByClass.map((c) => <TableRow key={c.className}><TableCell className="pl-4 font-medium">{c.className}</TableCell><TableCell className="text-right font-semibold tabular-nums">{c.total}</TableCell><TableCell className="text-right tabular-nums">{c.male}</TableCell><TableCell className="text-right pr-4 tabular-nums">{c.female}</TableCell></TableRow>)}</TableBody>
          </Table>
        </Panel>
        <div className="space-y-4">
          <Panel title="Staff by department" icon={BookUser}><div className="p-4"><MeterList empty="No staff yet." items={data.staffByDepartment.map((d) => ({ id: d.department, label: d.department, value: share(d.count, staff), text: String(d.count) }))} /></div></Panel>
          <Panel title="Admissions" icon={UserPlus}><div className="p-4"><MeterList empty="No applications yet." items={data.admissionsByStatus.map((a) => ({ id: a.status, label: humanize(a.status), value: share(a.count, applications), text: String(a.count) }))} /></div></Panel>
          <Panel title="Transport routes" icon={Bus}><div className="p-4"><MeterList empty="No routes yet." items={data.transportByRoute.map((t) => ({ id: t.route, label: t.route, note: t.vehicle ?? "No vehicle", value: t.seats ? share(t.riders, t.seats) : 0, text: t.seats ? `${t.riders} of ${t.seats} seats` : `${t.riders} students`, tone: t.seats && Number(t.riders) >= Number(t.seats) ? "bad" as const : "area" as const }))} /></div></Panel>
        </div>
      </div>
    </div>
  );
}

export function ReportsPage() {
  const { can } = useSession();
  const canAcademic = can("reports.view");
  const canFinancial = can("reports.financial");
  const canAdmin = can("reports.administrative");
  const canExport = can("reports.export");
  const defaultTab = canAcademic ? "academic" : canFinancial ? "financial" : "administrative";
  return (
    <>
      <PageHeader title="Reports" description="Academic, financial and administrative summaries" />
      <Tabs defaultValue={defaultTab} className="space-y-4">
        <TabsList>
          {canAcademic && <TabsTrigger value="academic">Academic</TabsTrigger>}
          {canFinancial && <TabsTrigger value="financial">Financial</TabsTrigger>}
          {canAdmin && <TabsTrigger value="administrative">Administrative</TabsTrigger>}
        </TabsList>
        {canAcademic && <TabsContent value="academic"><AcademicTab canExport={canExport} /></TabsContent>}
        {canFinancial && <TabsContent value="financial"><FinancialTab canExport={canExport} /></TabsContent>}
        {canAdmin && <TabsContent value="administrative"><AdminTab canExport={canExport} /></TabsContent>}
      </Tabs>
    </>
  );
}
