"use client";
import { useQuery } from "@tanstack/react-query";
import { FormSkeleton } from "@/components/feedback/loaders";
import { EmptyState, ErrorState, StatusBadge } from "@/components/feedback/states";
import { Panel } from "@/features/records/panels";
import { api } from "@/lib/api";
import { formatDate, humanize } from "@/lib/format";

interface Summary { session: string | null; counts: Record<string, number>; total: number; attended: number; percent: number | null; days: { id: string; date: string; status: string; note: string | null }[] }
export function StudentAttendanceSummary({ studentId, title = "Attendance" }: { studentId: string; title?: string }) {
  const { data, error, refetch } = useQuery({ queryKey: ["student-attendance", studentId], queryFn: () => api.get<Summary>(`/attendance/students/${studentId}`) });
  const exceptions = data?.days.filter((d) => d.status !== "present") ?? [];
  return (
    <Panel title={data?.session ? `${title}, ${data.session}` : title}>
      {error ? <ErrorState error={error} onRetry={() => void refetch()} /> : !data ? <div className="p-4"><FormSkeleton rows={2} /></div> : !data.total ? <EmptyState title="No attendance recorded yet" className="py-8" /> : (
        <>
          <div className="flex flex-wrap items-baseline gap-x-6 gap-y-2 px-4 py-3">
            <p><span className="text-2xl font-semibold tracking-tight tabular-nums">{data.percent}%</span> <span className="text-sm text-muted-foreground">{data.attended} of {data.total} days attended</span></p>
            <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">{Object.entries(data.counts).map(([k, n]) => <li key={k}>{humanize(k)} <span className="font-medium text-foreground tabular-nums">{n}</span></li>)}</ul>
          </div>
          <h3 className="border-t px-4 pt-3 text-xs font-medium text-muted-foreground">Days that were not fully present</h3>
          {exceptions.length ? <ul className="max-h-80 divide-y overflow-y-auto">{exceptions.map((d) => <li key={d.id} className="flex items-center justify-between gap-3 px-4 py-2 text-sm"><span>{formatDate(d.date)}{d.note && <span className="text-muted-foreground"> · {d.note}</span>}</span><StatusBadge status={d.status} /></li>)}</ul> : <p className="px-4 py-3 text-sm">None. Present every day.</p>}
        </>
      )}
    </Panel>
  );
}
