"use client";
import { useQuery } from "@tanstack/react-query";
import { Download } from "lucide-react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { FormSkeleton } from "@/components/feedback/loaders";
import { ErrorState } from "@/components/feedback/states";
import { PageHeader } from "@/components/layout/page";
import { buttonVariants } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Facts, Panel } from "@/features/records/panels";
import { formatMoney, humanize } from "@/lib/format";
import { api } from "@/lib/api";
import { useSession } from "@/lib/session";

interface AcademicData {
  attendanceByClass: { className: string; marked: number; present: number; absent: number; late: number; rate: number }[];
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
}

function AcademicTab({ canExport }: { canExport: boolean }) {
  const { data, error, refetch } = useQuery({ queryKey: ["report", "academic"], queryFn: () => api.get<AcademicData>("/reports/academic") });
  if (error) return <ErrorState error={error} onRetry={() => void refetch()} />;
  if (!data) return <FormSkeleton rows={5} />;
  return (
    <div className="space-y-4">
      <Panel title="Summary" actions={canExport && <a href="/api/v1/reports/export?type=academic" className={buttonVariants({ size: "sm", variant: "outline" })}><Download /> Export CSV</a>}>
        <Facts items={[["Homework assigned", String(data.summary.homeworkTotal)], ["Published report cards", String(data.summary.reportCardsTotal)]]} />
      </Panel>
      {data.attendanceByClass.length > 0 && (
        <Panel title="Attendance rate by class">
          <div className="h-64 p-4">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.attendanceByClass}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="className" /><YAxis domain={[0, 100]} /><Tooltip /><Bar dataKey="rate" fill="var(--primary)" radius={[4, 4, 0, 0]} /></BarChart>
            </ResponsiveContainer>
          </div>
          <Table>
            <TableHeader><TableRow><TableHead className="pl-4">Class</TableHead><TableHead className="text-right">Marked</TableHead><TableHead className="text-right">Present</TableHead><TableHead className="text-right">Absent</TableHead><TableHead className="text-right pr-4">Rate</TableHead></TableRow></TableHeader>
            <TableBody>{data.attendanceByClass.map((r) => <TableRow key={r.className}><TableCell className="pl-4 font-medium">{r.className}</TableCell><TableCell className="text-right tabular-nums">{r.marked}</TableCell><TableCell className="text-right tabular-nums">{r.present}</TableCell><TableCell className="text-right tabular-nums">{r.absent}</TableCell><TableCell className="text-right pr-4 tabular-nums">{r.rate}%</TableCell></TableRow>)}</TableBody>
          </Table>
        </Panel>
      )}
      {data.examPerformance.length > 0 && (
        <Panel title="Examination results">
          <Table>
            <TableHeader><TableRow><TableHead className="pl-4">Examination</TableHead><TableHead className="text-right">Students</TableHead><TableHead className="text-right">Average</TableHead><TableHead className="text-right pr-4">Pass rate</TableHead></TableRow></TableHeader>
            <TableBody>{data.examPerformance.map((e) => <TableRow key={e.examName}><TableCell className="pl-4 font-medium">{e.examName}</TableCell><TableCell className="text-right tabular-nums">{e.students}</TableCell><TableCell className="text-right tabular-nums">{e.avgPercentage}%</TableCell><TableCell className="text-right pr-4 tabular-nums">{e.passRate}%</TableCell></TableRow>)}</TableBody>
          </Table>
        </Panel>
      )}
    </div>
  );
}

function FinancialTab({ canExport }: { canExport: boolean }) {
  const { data, error, refetch } = useQuery({ queryKey: ["report", "financial"], queryFn: () => api.get<FinancialData>("/reports/financial") });
  if (error) return <ErrorState error={error} onRetry={() => void refetch()} />;
  if (!data) return <FormSkeleton rows={5} />;
  return (
    <div className="space-y-4">
      <Panel title="Totals" actions={canExport && <a href="/api/v1/reports/export?type=financial" className={buttonVariants({ size: "sm", variant: "outline" })}><Download /> Export CSV</a>}>
        <Facts items={[
          ["Billed", formatMoney(data.totals.billed)],
          ["Discounts", formatMoney(data.totals.discount)],
          ["Collected", formatMoney(data.totals.paid)],
          ["Outstanding", formatMoney(data.totals.balance)],
          ["Overdue", formatMoney(data.totals.overdue)],
        ]} />
      </Panel>
      {data.byMonth.length > 0 && (
        <Panel title="Monthly collection">
          <div className="h-64 p-4">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.byMonth.map((m) => ({ ...m, total: Number(m.total) }))}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="month" /><YAxis /><Tooltip /><Bar dataKey="total" fill="var(--primary)" radius={[4, 4, 0, 0]} /></BarChart>
            </ResponsiveContainer>
          </div>
        </Panel>
      )}
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="By class">
          <Table>
            <TableHeader><TableRow><TableHead className="pl-4">Class</TableHead><TableHead className="text-right">Billed</TableHead><TableHead className="text-right">Paid</TableHead><TableHead className="text-right pr-4">Balance</TableHead></TableRow></TableHeader>
            <TableBody>{data.byClass.map((c) => <TableRow key={c.className}><TableCell className="pl-4 font-medium">{c.className}</TableCell><TableCell className="text-right tabular-nums">{formatMoney(c.billed)}</TableCell><TableCell className="text-right tabular-nums">{formatMoney(c.paid)}</TableCell><TableCell className="text-right pr-4 tabular-nums">{formatMoney(c.balance)}</TableCell></TableRow>)}</TableBody>
          </Table>
        </Panel>
        <Panel title="By payment method">
          <Table>
            <TableHeader><TableRow><TableHead className="pl-4">Method</TableHead><TableHead className="text-right">Payments</TableHead><TableHead className="text-right pr-4">Total</TableHead></TableRow></TableHeader>
            <TableBody>{data.byMethod.map((m) => <TableRow key={m.method}><TableCell className="pl-4 font-medium">{humanize(m.method)}</TableCell><TableCell className="text-right tabular-nums">{m.count}</TableCell><TableCell className="text-right pr-4 tabular-nums">{formatMoney(m.total)}</TableCell></TableRow>)}</TableBody>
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
      <Panel title="Campus snapshot" actions={canExport && <a href="/api/v1/reports/export?type=administrative" className={buttonVariants({ size: "sm", variant: "outline" })}><Download /> Export CSV</a>}>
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
            <TableBody>{data.studentsByClass.map((c) => <TableRow key={c.className}><TableCell className="pl-4 font-medium">{c.className}</TableCell><TableCell className="text-right tabular-nums">{c.total}</TableCell><TableCell className="text-right tabular-nums">{c.male}</TableCell><TableCell className="text-right pr-4 tabular-nums">{c.female}</TableCell></TableRow>)}</TableBody>
          </Table>
        </Panel>
        <Panel title="Staff by department">
          <Table>
            <TableHeader><TableRow><TableHead className="pl-4">Department</TableHead><TableHead className="text-right pr-4">Staff</TableHead></TableRow></TableHeader>
            <TableBody>{data.staffByDepartment.map((d) => <TableRow key={d.department}><TableCell className="pl-4 font-medium">{d.department}</TableCell><TableCell className="text-right pr-4 tabular-nums">{d.count}</TableCell></TableRow>)}</TableBody>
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
      <Tabs defaultValue={defaultTab}>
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
