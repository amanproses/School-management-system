"use client";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { PageHeader } from "@/components/layout/page";
import { platformNavigation, schoolNavigation, visibleNavigation } from "@/components/layout/navigation";
import { api } from "@/lib/api";
import { formatMoney } from "@/lib/format";
import { useSession } from "@/lib/session";

interface Overview {
  session: { name: string } | null;
  people?: { students: number; staff: number; pendingAdmissions: number; pendingLeaves: number };
  attendanceToday?: { marked: number; present: number; absent: number; rate: number | null };
  fees?: { outstanding: string; overdue: string; collectedMonth: string; collectedToday: string };
  library?: { totalCopies: number; issued: number; overdue: number };
  transport?: { vehicles: number; routes: number; riders: number };
}

function Metric({ label, value, hint, href }: { label: string; value: string | number; hint?: string; href: string }) {
  return (
    <Link href={href} className="block rounded-lg border bg-card p-4 outline-none transition-colors hover:border-ring focus-visible:ring-2 focus-visible:ring-ring">
      <span className="block text-xs font-medium text-muted-foreground">{label}</span>
      <span className="mt-1 block text-2xl font-semibold tracking-tight tabular-nums">{value}</span>
      {hint && <span className="mt-0.5 block text-xs text-muted-foreground">{hint}</span>}
    </Link>
  );
}

export function Home() {
  const { user, school, can } = useSession();
  const isPlatform = user.userType === "platform";
  const { data: overview } = useQuery({
    queryKey: ["reports-overview"],
    enabled: !isPlatform,
    queryFn: () => api.get<Overview>("/reports/overview"),
  });
  const items = visibleNavigation(isPlatform ? platformNavigation : schoolNavigation, can).flatMap((g) => g.items).filter((i) => i.href !== "/app");

  return (
    <div className="space-y-6">
      <PageHeader title={`Welcome, ${user.name}`} description={[school?.name ?? "Platform administration", overview?.session?.name].filter(Boolean).join(" · ")} />
      {school && !school.onboarded && can("school.update") && (
        <Link href="/app/setup" className="flex items-center justify-between gap-4 rounded-lg border border-info/25 bg-info/5 px-4 py-3 text-sm outline-none hover:border-info focus-visible:ring-2 focus-visible:ring-ring">
          <span><span className="block font-medium">Finish setting up your school</span><span className="text-secondary-foreground">Add your session, classes and subjects to start using it.</span></span>
          <span className="shrink-0 font-medium text-primary">Continue setup</span>
        </Link>
      )}
      {overview && (overview.people || overview.attendanceToday || overview.fees || overview.library || overview.transport) && (
        <section aria-label="Key figures" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {overview.people && <Metric label="Active students" value={overview.people.students} hint={`${overview.people.pendingAdmissions} pending admissions`} href="/app/students" />}
          {overview.people && <Metric label="Active staff" value={overview.people.staff} hint={`${overview.people.pendingLeaves} pending leave requests`} href="/app/staff" />}
          {overview.attendanceToday && <Metric label="Attendance today" value={overview.attendanceToday.rate === null ? "—" : `${overview.attendanceToday.rate}%`} hint={overview.attendanceToday.marked ? `${overview.attendanceToday.present} present, ${overview.attendanceToday.absent} absent` : "Not marked yet"} href="/app/attendance" />}
          {overview.fees && <Metric label="Fees collected (month)" value={formatMoney(overview.fees.collectedMonth)} hint={`${formatMoney(overview.fees.overdue)} overdue`} href="/app/fees/invoices" />}
          {overview.library && <Metric label="Library books issued" value={overview.library.issued} hint={`${overview.library.overdue} overdue · ${overview.library.totalCopies} copies`} href="/app/library/issues" />}
          {overview.transport && <Metric label="Transport riders" value={overview.transport.riders} hint={`${overview.transport.routes} routes · ${overview.transport.vehicles} vehicles`} href="/app/transport" />}
        </section>
      )}
      <section aria-label="Shortcuts">
        <h2 className="mb-2 text-sm font-semibold text-secondary-foreground">Quick access</h2>
        <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {[...items.map((i) => ({ href: i.href, label: i.label })), { href: "/app/account", label: "Account and security" }].map((i) => (
            <li key={i.href}><Link href={i.href} className="block rounded-lg border bg-card px-4 py-3 text-sm font-medium outline-none hover:border-ring focus-visible:ring-2 focus-visible:ring-ring">{i.label}</Link></li>
          ))}
        </ul>
      </section>
    </div>
  );
}
