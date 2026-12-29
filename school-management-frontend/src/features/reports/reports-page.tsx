"use client";
import { useQuery } from "@tanstack/react-query";
import { Download } from "lucide-react";
import { useState } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { toast } from "sonner";
import { ChartTooltip, FeeCollectionChart } from "@/components/dashboard/charts";
import { FormSkeleton } from "@/components/feedback/loaders";
import { ErrorState } from "@/components/feedback/states";
import { PageHeader } from "@/components/layout/page";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Facts, Panel } from "@/features/records/panels";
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
function AcademicTab({ canExport }: { canExport: boolean }) {
  const { data, error, refetch } = useQuery({ queryKey: ["report", "academic"], queryFn: () => api.get<AcademicData>("/reports/academic") });
  if (error) return <ErrorState error={error} onRetry={() => void refetch()} />;
  if (!data) return <FormSkeleton rows={5} />;
  return (
    <div className="space-y-4">
      <Panel title="Summary" actions={canExport && <ExportMenu type="academic" />}>
        <Facts items={[["Homework assigned", String(data.summary.homeworkTotal)], ["Published report cards", String(data.summary.reportCardsTotal)]]} />
      </Panel>
      {data.attendanceByClass.length > 0 && (
        <Panel title="Attendance rate by class">
          <div className="h-68 p-4">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.attendanceByClass} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                <CartesianGrid stroke="var(--border)" vertical={false} />
                <XAxis dataKey="className" tick={{ fill: "var(--muted-foreground)", fontSize: 11 }} axisLine={false} tickLine={false} />
                <YAxis domain={[0, 100]} unit="%" tick={{ fill: "var(--muted-foreground)", fontSize: 11 }} axisLine={false} tickLine={false} />
                <Tooltip cursor={{ fill: "var(--muted)" }} content={<ChartTooltip valueFormatter={(v) => `${v}%`} />} />
                <Bar dataKey="rate" name="Attendance rate" fill="var(--chart-1)" radius={[4, 4, 0, 0]} maxBarSize={36} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <Table>
            <TableHeader><TableRow><TableHead className="pl-4">Class</TableHead><TableHead className="text-right">Marked</TableHead><TableHead className="text-right">Present</TableHead><TableHead className="text-right">Absent</TableHead><TableHead className="text-right">Late</TableHead><TableHead className="text-right">Half day</TableHead><TableHead className="text-right pr-4">Rate</TableHead></TableRow></TableHeader>
            <TableBody>{data.attendanceByClass.map((r) => <TableRow key={r.className}><TableCell className="pl-4 font-medium">{r.className}</TableCell><TableCell className="text-right tabular-nums">{r.marked}</TableCell><TableCell className="text-right tabular-nums">{r.present}</TableCell><TableCell className="text-right tabular-nums">{r.absent}</TableCell><TableCell className="text-right tabular-nums">{r.late}</TableCell><TableCell className="text-right tabular-nums">{r.halfDay}</TableCell><TableCell className="text-right pr-4 font-semibold tabular-nums">{r.rate}%</TableCell></TableRow>)}</TableBody>
          </Table>
        </Panel>
      )}
      {data.examPerformance.length > 0 && (
        <Panel title="Examination results">
          <Table>
            <TableHeader><TableRow><TableHead className="pl-4">Examination</TableHead><TableHead className="text-right">Students</TableHead><TableHead className="text-right">Average</TableHead><TableHead className="text-right pr-4">Pass rate</TableHead></TableRow></TableHeader>
            <TableBody>{data.examPerformance.map((e) => <TableRow key={e.examName}><TableCell className="pl-4 font-medium">{e.examName}</TableCell><TableCell className="text-right tabular-nums">{e.students}</TableCell><TableCell className="text-right tabular-nums">{e.avgPercentage}%</TableCell><TableCell className="text-right pr-4 font-semibold tabular-nums">{e.passRate}%</TableCell></TableRow>)}</TableBody>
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
  if (!data) return <FormSkeleton rows={5} />;
  return (
    <div className="space-y-4">
      <Panel title="Totals" actions={canExport && <ExportMenu type="financial" />}>
        <Facts items={[
          ["Billed", formatMoney(data.totals.billed, school?.currency, school?.locale)],
          ["Discounts", formatMoney(data.totals.discount, school?.currency, school?.locale)],
          ["Collected", formatMoney(data.totals.paid, school?.currency, school?.locale)],
          ["Outstanding", formatMoney(data.totals.balance, school?.currency, school?.locale)],
          ["Overdue", formatMoney(data.totals.overdue, school?.currency, school?.locale)],
        ]} />
      </Panel>
      {data.byMonth.length > 0 && (
        <Panel title="Monthly collection">
          <div className="p-4">
            <FeeCollectionChart data={data.byMonth} currency={school?.currency} locale={school?.locale} />
          </div>
        </Panel>
      )}
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="By class">
          <Table>
            <TableHeader><TableRow><TableHead className="pl-4">Class</TableHead><TableHead className="text-right">Billed</TableHead><TableHead className="text-right">Paid</TableHead><TableHead className="text-right pr-4">Balance</TableHead></TableRow></TableHeader>
            <TableBody>{data.byClass.map((c) => <TableRow key={c.className}><TableCell className="pl-4 font-medium">{c.className}</TableCell><TableCell className="text-right tabular-nums">{formatMoney(c.billed, school?.currency, school?.locale)}</TableCell><TableCell className="text-right tabular-nums">{formatMoney(c.paid, school?.currency, school?.locale)}</TableCell><TableCell className="text-right pr-4 font-semibold tabular-nums">{formatMoney(c.balance, school?.currency, school?.locale)}</TableCell></TableRow>)}</TableBody>
          </Table>
        </Panel>
        <Panel title="By payment method">
          <Table>
            <TableHeader><TableRow><TableHead className="pl-4">Method</TableHead><TableHead className="text-right">Payments</TableHead><TableHead className="text-right pr-4">Total</TableHead></TableRow></TableHeader>
            <TableBody>{data.byMethod.map((m) => <TableRow key={m.method}><TableCell className="pl-4 font-medium">{humanize(m.method)}</TableCell><TableCell className="text-right tabular-nums">{m.count}</TableCell><TableCell className="text-right pr-4 font-semibold tabular-nums">{formatMoney(m.total, school?.currency, school?.locale)}</TableCell></TableRow>)}</TableBody>
          </Table>
        </Panel>
      </div>
    </div>
  );
}

function AdminTab({ canExport }: { canExport: boolean }) {
  const { data, error, refetch } = useQuery({ queryKey: ["report", "administrative"], queryFn: () => api.get<AdminData>("/reports/administrative") });
  if (error) return <ErrorState error={error} onRetry={() => void refetch()} />;
  if (!data) return <FormSkeleton rows={5} />;
  return (
    <div className="space-y-4">
      <Panel title="Campus snapshot" actions={canExport && <ExportMenu type="administrative" />}>
        <Facts items={[
          ["Library copies", String(data.library.totalCopies)],
          ["Books issued", String(data.library.issued)],
          ["Overdue books", String(data.library.overdue)],
          ["Active vehicles", String(data.transport.vehicles)],
          ["Active routes", String(data.transport.routes)],
          ["Students using transport", String(data.transport.riders)],
        ]} />
      </Panel>
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Students by class">
          <Table>
            <TableHeader><TableRow><TableHead className="pl-4">Class</TableHead><TableHead className="text-right">Total</TableHead><TableHead className="text-right">Male</TableHead><TableHead className="text-right pr-4">Female</TableHead></TableRow></TableHeader>
            <TableBody>{data.studentsByClass.map((c) => <TableRow key={c.className}><TableCell className="pl-4 font-medium">{c.className}</TableCell><TableCell className="text-right font-semibold tabular-nums">{c.total}</TableCell><TableCell className="text-right tabular-nums">{c.male}</TableCell><TableCell className="text-right pr-4 tabular-nums">{c.female}</TableCell></TableRow>)}</TableBody>
          </Table>
        </Panel>
        <Panel title="Staff by department">
          <Table>
            <TableHeader><TableRow><TableHead className="pl-4">Department</TableHead><TableHead className="text-right pr-4">Staff</TableHead></TableRow></TableHeader>
            <TableBody>{data.staffByDepartment.map((d) => <TableRow key={d.department}><TableCell className="pl-4 font-medium">{d.department}</TableCell><TableCell className="text-right pr-4 font-semibold tabular-nums">{d.count}</TableCell></TableRow>)}</TableBody>
          </Table>
        </Panel>
        <Panel title="Transport routes">
          <Table>
            <TableHeader><TableRow><TableHead className="pl-4">Route</TableHead><TableHead>Vehicle</TableHead><TableHead className="text-right">Seats</TableHead><TableHead className="text-right pr-4">Students</TableHead></TableRow></TableHeader>
            <TableBody>{data.transportByRoute.map((t) => <TableRow key={t.route}><TableCell className="pl-4 font-medium">{t.route}</TableCell><TableCell>{t.vehicle}</TableCell><TableCell className="text-right tabular-nums">{t.seats}</TableCell><TableCell className="text-right pr-4 font-semibold tabular-nums">{t.riders}</TableCell></TableRow>)}</TableBody>
          </Table>
        </Panel>
        <Panel title="Admissions">
          <Table>
            <TableHeader><TableRow><TableHead className="pl-4">Status</TableHead><TableHead className="text-right pr-4">Applications</TableHead></TableRow></TableHeader>
            <TableBody>{data.admissionsByStatus.map((a) => <TableRow key={a.status}><TableCell className="pl-4 font-medium">{humanize(a.status)}</TableCell><TableCell className="text-right pr-4 font-semibold tabular-nums">{a.count}</TableCell></TableRow>)}</TableBody>
          </Table>
        </Panel>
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
