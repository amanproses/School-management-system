"use client";
import { useQuery } from "@tanstack/react-query";
import { CalendarCheck2 } from "lucide-react";
import { FormSkeleton } from "@/components/feedback/loaders";
import { EmptyState, ErrorState, StatusBadge } from "@/components/feedback/states";
import { CountUp } from "@/components/visual/count-up";
import { Ring, SplitBar } from "@/components/visual/figures";
import { Panel } from "@/features/records/panels";
import { api } from "@/lib/api";
import { formatDate, formatMonth, humanize } from "@/lib/format";
import { cn } from "@/lib/utils";

interface Day { id: string; date: string; status: string; note: string | null }
interface Summary { session: string | null; counts: Record<string, number>; total: number; attended: number; percent: number | null; days: Day[] }
export const statusFill: Record<string, string> = { present: "bg-success", absent: "bg-destructive", late: "bg-warning", half_day: "bg-marigold", leave: "bg-info" };
const statusColor: Record<string, string> = { present: "var(--success)", absent: "var(--destructive)", late: "var(--warning)", half_day: "var(--marigold)", leave: "var(--info)" };
const cellLook: Record<string, string> = { present: "bg-success/15 text-success", absent: "bg-destructive text-white dark:text-[#18181b]", late: "bg-warning/20 text-warning ring-1 ring-warning ring-inset", half_day: "bg-marigold/30 text-foreground", leave: "bg-info/20 text-info" };

/** The latest months as wall calendars. A picture only: the list beside it says the same in words. */
function Months({ days }: { days: Day[] }) {
  const byDate = new Map(days.map((d) => [d.date.slice(0, 10), d.status]));
  const months = [...new Set(days.map((d) => d.date.slice(0, 7)))].sort().slice(-3);
  return (
    <div aria-hidden className="grid grid-cols-[repeat(auto-fit,minmax(11.5rem,1fr))] gap-5">{months.map((m) => {
      const [y, n] = m.split("-").map(Number) as [number, number];
      const before = (new Date(Date.UTC(y, n - 1, 1)).getUTCDay() + 6) % 7;
      const length = new Date(Date.UTC(y, n, 0)).getUTCDate();
      return (
        <div key={m} className="max-w-64">
          <p className="mb-2 text-sm font-semibold">{formatMonth(m)}</p>
          <div className="grid grid-cols-7 gap-1 text-center text-[11px] tabular-nums">
            {["M", "T", "W", "T", "F", "S", "S"].map((d, i) => <span key={i} className="pb-0.5 text-muted-foreground">{d}</span>)}
            {Array.from({ length: before }, (_, i) => <span key={`b${i}`} />)}
            {Array.from({ length }, (_, i) => {
              const date = `${m}-${String(i + 1).padStart(2, "0")}`;
              const status = byDate.get(date);
              return <span key={date} title={status && `${formatDate(date)}: ${humanize(status)}`} className={cn("flex aspect-square items-center justify-center rounded-md font-medium", status ? cellLook[status] : "text-muted-foreground")}>{i + 1}</span>;
            })}
          </div>
        </div>
      );
    })}</div>
  );
}
export function StudentAttendanceSummary({ studentId, title = "Attendance" }: { studentId: string; title?: string }) {
  const { data, error, refetch } = useQuery({ queryKey: ["student-attendance", studentId], queryFn: () => api.get<Summary>(`/attendance/students/${studentId}`) });
  const exceptions = data?.days.filter((d) => d.status !== "present") ?? [];
  return (
    <Panel title={data?.session ? `${title}, ${data.session}` : title} icon={CalendarCheck2}>
      {error ? <ErrorState error={error} onRetry={() => void refetch()} /> : !data ? <div className="p-4"><FormSkeleton rows={2} /></div> : !data.total ? <EmptyState title="No attendance recorded yet" className="py-8" /> : (
        <>
          <div className="flex flex-wrap items-center gap-x-8 gap-y-4 px-4 py-4">
            <div className="flex items-center gap-4">
              <Ring value={data.percent ?? 0} size={92} stroke={9} tone={(data.percent ?? 100) < 75 ? "bad" : "area"}><span className="text-xl font-semibold tracking-tight"><CountUp value={`${data.percent}%`} /></span></Ring>
              <p className="text-sm"><span className="block font-semibold">{data.attended} of {data.total} days attended</span><span className="text-muted-foreground">This session</span></p>
            </div>
            <div className="min-w-60 flex-1"><SplitBar label="Days" parts={Object.entries(data.counts).map(([k, n]) => ({ name: humanize(k), value: n, text: String(n), color: statusColor[k] ?? "var(--muted-foreground)" }))} /></div>
          </div>
          <div className="grid border-t lg:grid-cols-[1.4fr_1fr]">
            <div className="px-4 py-4"><Months days={data.days} /></div>
            <div className="border-t lg:border-t-0 lg:border-l">
              <h3 className="px-4 pt-4 text-sm font-semibold">Days that were not fully present</h3>
              {exceptions.length ? <ul className="mt-1 max-h-64 divide-y overflow-y-auto">{exceptions.map((d) => <li key={d.id} className="flex items-center justify-between gap-3 px-4 py-2 text-sm"><span>{formatDate(d.date)}{d.note && <span className="text-muted-foreground"> · {d.note}</span>}</span><StatusBadge status={d.status} /></li>)}</ul> : <p className="px-4 py-3 text-sm text-muted-foreground">None. Present every day.</p>}
            </div>
          </div>
        </>
      )}
    </Panel>
  );
}
