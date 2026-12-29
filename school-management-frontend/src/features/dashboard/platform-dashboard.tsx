"use client";
import { useQuery } from "@tanstack/react-query";
import { Building2, CalendarClock, Inbox, Users } from "lucide-react";
import { CountChart } from "@/components/dashboard/charts";
import { FormSkeleton } from "@/components/feedback/loaders";
import { ErrorState } from "@/components/feedback/states";
import { api } from "@/lib/api";
import { formatDate, formatMonth } from "@/lib/format";
import { Figure, LinkRows, Nothing, Widget } from "./widgets";

interface PlatformData { activeSchools: number; suspendedSchools: number; pendingApplications: number; activeUsers: number; endingSoon: number; pending: { id: string; schoolName: string; city: string | null; createdAt: string }[]; schoolsByMonth: { month: string; schools: number }[] }
export function PlatformDashboard() {
  const { data: d, error, refetch } = useQuery({ queryKey: ["platform-dashboard"], queryFn: () => api.get<PlatformData>("/platform/dashboard") });
  if (error) return <ErrorState error={error} onRetry={() => void refetch()} />;
  if (!d) return <FormSkeleton rows={6} />;
  return (
    <>
      <section aria-label="Key figures" className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <Figure label="Active schools" value={String(d.activeSchools)} hint={Number(d.suspendedSchools) ? `${d.suspendedSchools} suspended` : "None suspended"} href="/app/platform/schools" icon={Building2} />
        <Figure label="Applications waiting" value={String(d.pendingApplications)} hint="To approve or reject" href="/app/platform/applications" icon={Inbox} />
        <Figure label="Subscriptions ending" value={String(d.endingSoon)} hint="In the next 30 days" href="/app/platform/schools" icon={CalendarClock} alert={Number(d.endingSoon) > 0} />
        <Figure label="School users" value={String(d.activeUsers)} hint="Active accounts" href="/app/platform/schools" icon={Users} />
      </section>
      <div className="grid gap-4 lg:grid-cols-2">
        <Widget title="Applications waiting" href="/app/platform/applications" link="View all"><LinkRows empty="Every application has been reviewed." rows={d.pending.map((p) => ({ id: p.id, href: "/app/platform/applications", title: p.schoolName, detail: p.city, end: formatDate(p.createdAt) }))} /></Widget>
        <Widget title="New schools" description="Schools added each month, last 12 months">{d.schoolsByMonth.length ? <CountChart data={d.schoolsByMonth.map((m) => ({ label: formatMonth(m.month), value: Number(m.schools) }))} name="Schools" /> : <Nothing>No schools yet.</Nothing>}</Widget>
      </div>
    </>
  );
}
