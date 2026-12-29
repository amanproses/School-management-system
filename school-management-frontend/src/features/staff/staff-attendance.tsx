"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { toast } from "sonner";
import { CommonDataGrid } from "@/components/data-grid/common-data-grid";
import type { GridConfig, GridRow } from "@/components/data-grid/types";
import { FormSkeleton, LoadingButton } from "@/components/feedback/loaders";
import { EmptyState, ErrorState, StatusBadge } from "@/components/feedback/states";
import { PageHeader } from "@/components/layout/page";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Meter, share } from "@/components/visual/figures";
import { PersonMark } from "@/components/visual/person";
import { statusFill } from "@/features/attendance/student-summary";
import { StatusPicker } from "@/features/records/status-picker";
import { asOptions } from "@/features/records/people-fields";
import { api, messageOf } from "@/lib/api";
import { formatDate, humanize, localToday as now } from "@/lib/format";
import { useSession } from "@/lib/session";
import { cn } from "@/lib/utils";

const statuses = ["present", "absent", "late", "half_day", "leave"] as const;
interface Row { id: string; fullName: string; employeeCode: string; status: string | null; checkIn: string | null; checkOut: string | null; note: string | null }
const key = (r: Row) => [r.status, r.checkIn?.slice(0, 5) ?? "", r.checkOut?.slice(0, 5) ?? ""].join("|");

function DaySheet({ date, saved }: { date: string; saved: Row[] }) {
  const client = useQueryClient();
  const { can } = useSession();
  const [rows, setRows] = useState(saved);
  const [busy, setBusy] = useState(false);
  const changed = rows.filter((r, i) => r.status && key(r) !== key(saved[i]!));
  const badTimes = (r: Row) => Boolean(r.checkIn && r.checkOut && r.checkOut.slice(0, 5) <= r.checkIn.slice(0, 5));
  const wrong = changed.find(badTimes);
  const set = (id: string, patch: Partial<Row>) => setRows((all) => all.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const mark = can("employee_attendance.mark");
  const save = async () => {
    setBusy(true);
    try {
      await api.put("/employees/attendance/day", { date, entries: changed.map(({ id, status, checkIn, checkOut, note }) => ({ employeeId: id, status, checkIn, checkOut, note })) });
      toast.success("Attendance saved");
      await Promise.all([client.invalidateQueries({ queryKey: ["staff-day", date] }), client.invalidateQueries({ queryKey: ["grid", "/employees/attendance"] })]);
    } catch (e) { toast.error(messageOf(e)); } finally { setBusy(false); }
  };
  if (!rows.length) return <EmptyState title="No staff on this date" description="Only people who had joined by then are listed." />;
  return (
    <div className="erp-card rounded-xl">
      <div className="border-b px-4 py-3">
        <p className="mb-2 flex flex-wrap items-baseline justify-between gap-x-4 text-sm"><span className="font-semibold">{formatDate(date)}</span><span className="text-muted-foreground tabular-nums">{rows.filter((r) => r.status).length} of {rows.length} staff done</span></p>
        <Meter value={share(rows.filter((r) => r.status).length, rows.length)} className="h-2" />
        <dl className="mt-2.5 flex flex-wrap gap-x-5 gap-y-1 text-xs">{statuses.map((s) => <div key={s} className="flex items-center gap-1.5"><span aria-hidden className={cn("size-2 rounded-full", statusFill[s])} /><dt className="text-muted-foreground">{humanize(s)}</dt><dd className="font-semibold tabular-nums">{rows.filter((r) => r.status === s).length}</dd></div>)}</dl>
      </div>
      <ul className="sheet-rows divide-y">{rows.map((r) => (
        <li key={r.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2">
          <PersonMark name={r.fullName} />
          <span className="min-w-36 flex-1 text-sm"><span className="block font-medium">{r.fullName}</span><span className="text-xs text-muted-foreground">{r.employeeCode}</span></span>
          <StatusPicker label={`Status of ${r.fullName}`} options={statuses} value={r.status} disabled={!mark} onChange={(status) => set(r.id, { status })} />
          <span className="flex gap-3"><span className="flex items-center gap-1.5 text-xs text-muted-foreground"><span aria-hidden>In</span><Input type="time" className="h-7 w-28" aria-label={`Check-in of ${r.fullName}`} disabled={!mark} value={r.checkIn?.slice(0, 5) ?? ""} onChange={(e) => set(r.id, { checkIn: e.target.value || null })} /></span><span className="flex items-center gap-1.5 text-xs text-muted-foreground"><span aria-hidden>Out</span><Input type="time" className="h-7 w-28" aria-label={`Check-out of ${r.fullName}`} min={r.checkIn?.slice(0, 5)} aria-invalid={badTimes(r) || undefined} disabled={!mark} value={r.checkOut?.slice(0, 5) ?? ""} onChange={(e) => set(r.id, { checkOut: e.target.value || null })} /></span></span>
        </li>
      ))}</ul>
      {mark && <div className="sticky bottom-0 flex flex-wrap items-center justify-between gap-2 rounded-b-xl border-t bg-card/95 px-4 py-3 backdrop-blur"><Button size="sm" variant="outline" onClick={() => setRows((all) => all.map((r) => (r.status ? r : { ...r, status: "present" })))}>Mark the rest present</Button><span className="flex items-center gap-3 text-sm text-muted-foreground">{wrong ? <span role="alert" className="text-destructive">{wrong.fullName}: check-out must be after check-in</span> : changed.length > 0 && `${changed.length} not saved`}<LoadingButton size="sm" loading={busy} disabled={!changed.length || Boolean(wrong)} onClick={() => void save()}>Save attendance</LoadingButton></span></div>}
    </div>
  );
}
const history: GridConfig<GridRow> = {
  module: "employee-attendance", title: "Staff attendance", endpoint: "/employees/attendance", defaultSort: "date:desc,fullName:asc",
  columns: [{ key: "fullName", header: "Name", type: "text", width: 210, pinned: "start", mark: "person" }, { key: "date", header: "Date", type: "date", width: 130 }, { key: "status", header: "Status", type: "enum", width: 120, options: asOptions(statuses), render: (r) => <StatusBadge status={String(r.status)} /> }, { key: "checkIn", header: "In", type: "text", width: 100 }, { key: "checkOut", header: "Out", type: "text", width: 100 }, { key: "note", header: "Note", type: "text", width: 220 }, { key: "employeeCode", header: "Staff code", type: "text", width: 120, hidden: true }],
};
export function StaffAttendancePage() {
  const id = useId();
  const { can } = useSession();
  const [date, setDate] = useState(now);
  const day = useQuery({ queryKey: ["staff-day", date], enabled: Boolean(date), queryFn: () => api.get<{ rows: Row[] }>(`/employees/attendance/day?date=${date}`), staleTime: 0, refetchOnReconnect: false });
  return (
    <>
      <PageHeader title="Staff attendance" description="One record for each person and day. Approved leave is filled in for you." />
      <Tabs defaultValue="day">
        <TabsList><TabsTrigger value="day">Mark a day</TabsTrigger>{can("employee_attendance.view") && <TabsTrigger value="history">History</TabsTrigger>}</TabsList>
        <TabsContent value="day" className="space-y-3">
          <div className="w-44 space-y-1.5"><Label htmlFor={id} className="text-xs">Date</Label><Input id={id} type="date" max={now()} value={date} onChange={(e) => setDate(e.target.value)} /></div>
          {day.error ? <ErrorState error={day.error} onRetry={() => void day.refetch()} /> : !day.data ? <FormSkeleton rows={5} /> : <DaySheet key={`${date}-${day.dataUpdatedAt}`} date={date} saved={day.data.rows} />}
        </TabsContent>
        <TabsContent value="history"><CommonDataGrid config={history} /></TabsContent>
      </Tabs>
    </>
  );
}
