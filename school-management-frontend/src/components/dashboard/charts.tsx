"use client";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { formatMoney, formatMonth, shortMoney } from "@/lib/format";

interface TooltipPayloadItem {
  name?: string;
  value?: number | string;
  color?: string;
  dataKey?: string;
}

export function ChartTooltip({
  active,
  payload,
  label,
  valueFormatter,
}: {
  active?: boolean;
  payload?: TooltipPayloadItem[];
  label?: string;
  valueFormatter?: (v: number, key?: string) => string;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-xl border border-border bg-popover px-3 py-2 text-xs shadow-lg">
      {label && <p className="mb-1 font-semibold text-foreground">{label}</p>}
      <div className="space-y-1">
        {payload.map((entry, idx) => (
          <div key={idx} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-muted-foreground">
              <span className="size-2 rounded-full" style={{ backgroundColor: entry.color }} />
              {entry.name}
            </span>
            <span className="font-semibold text-foreground tabular-nums">
              {valueFormatter ? valueFormatter(Number(entry.value ?? 0), entry.dataKey) : String(entry.value ?? 0)}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Today's attendance as one ring with its figures beside it. */
export function AttendanceDonut({ present, absent, leave, rate }: { present: number; absent: number; leave: number; rate: number | null }) {
  const parts = [{ name: "Present", value: present, color: "var(--success)" }, { name: "Absent", value: absent, color: "var(--destructive)" }, { name: "On leave", value: leave, color: "var(--muted-foreground)" }];
  const marked = present + absent + leave > 0;
  return (
    <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-3 py-2">
      <div className="relative size-36 shrink-0" aria-hidden>
        <PieChart width={144} height={144} accessibilityLayer={false}>
          <Pie data={marked ? parts.filter((p) => p.value) : [{ name: "Not marked", value: 1, color: "var(--border)" }]} dataKey="value" nameKey="name" innerRadius={52} outerRadius={68} stroke="var(--card)" strokeWidth={marked ? 2 : 0} startAngle={90} endAngle={-270} isAnimationActive={false}>
            {(marked ? parts.filter((p) => p.value) : [{ name: "Not marked", color: "var(--border)" }]).map((p) => <Cell key={p.name} fill={p.color} />)}
          </Pie>
        </PieChart>
        <span className="absolute inset-0 flex flex-col items-center justify-center"><span className="text-2xl font-semibold tabular-nums">{rate === null ? "–" : `${Math.round(rate)}%`}</span><span className="text-xs text-muted-foreground">{marked ? "present" : "not marked"}</span></span>
      </div>
      <dl className="min-w-32 flex-1 space-y-2 text-sm">{parts.map((p) => <div key={p.name} className="flex items-center justify-between gap-3"><dt className="flex items-center gap-2 text-muted-foreground"><span aria-hidden className="size-2 rounded-full" style={{ background: p.color }} />{p.name}</dt><dd className="font-semibold tabular-nums">{p.value}</dd></div>)}</dl>
    </div>
  );
}

/** Every month from the first to the last, so a month without payments shows as empty instead of being skipped. */
export function everyMonth(data: { month: string; total: string }[]) {
  const known = new Map(data.map((d) => [d.month, Number(d.total)]));
  const months = [...known.keys()].sort();
  const all: { month: string; total: number }[] = [];
  for (let m = months[0]; m && m <= months.at(-1)!;) {
    all.push({ month: m, total: known.get(m) ?? 0 });
    const [y, n] = m.split("-").map(Number) as [number, number];
    m = n === 12 ? `${y + 1}-01` : `${y}-${String(n + 1).padStart(2, "0")}`;
  }
  return all.slice(-12);
}
export function FeeCollectionChart({ data, currency, locale }: { data: { month: string; total: string }[]; currency?: string; locale?: string }) {
  const chartData = everyMonth(data).map((d) => ({ ...d, month: formatMonth(d.month, locale) }));
  return (
    <div className="h-60 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={chartData} margin={{ top: 10, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid stroke="var(--border)" vertical={false} />
          <XAxis dataKey="month" tick={{ fill: "var(--muted-foreground)", fontSize: 11 }} axisLine={false} tickLine={false} />
          <YAxis tick={{ fill: "var(--muted-foreground)", fontSize: 11 }} axisLine={false} tickLine={false} width={56} tickFormatter={(v: number) => shortMoney(v, currency, locale)} />
          <Tooltip cursor={{ fill: "var(--muted)" }} content={<ChartTooltip valueFormatter={(v) => formatMoney(String(v), currency, locale)} />} />
          <Bar dataKey="total" name="Collected" fill="var(--chart-1)" radius={[4, 4, 0, 0]} maxBarSize={36} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function ClassDistributionChart({
  data,
}: {
  data: { className: string; total: number; male: number; female: number }[];
}) {
  return (
    <div className="h-64 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 10, right: 12, left: -12, bottom: 0 }}>
          <CartesianGrid stroke="var(--border)" vertical={false} />
          <XAxis dataKey="className" tick={{ fill: "var(--muted-foreground)", fontSize: 11 }} axisLine={false} tickLine={false} />
          <YAxis tick={{ fill: "var(--muted-foreground)", fontSize: 11 }} axisLine={false} tickLine={false} allowDecimals={false} />
          <Tooltip cursor={{ fill: "var(--muted)" }} content={<ChartTooltip />} />
          <Bar dataKey="male" name="Male" stackId="a" fill="var(--chart-1)" radius={[0, 0, 0, 0]} maxBarSize={32} />
          <Bar dataKey="female" name="Female" stackId="a" fill="var(--chart-4)" stroke="var(--card)" strokeWidth={1} radius={[4, 4, 0, 0]} maxBarSize={32} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function AttendanceByClassChart({
  data,
}: {
  data: { className: string; rate: number }[];
}) {
  return (
    <div className="h-64 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 10, right: 12, left: -12, bottom: 0 }}>
          <CartesianGrid stroke="var(--border)" vertical={false} />
          <XAxis dataKey="className" tick={{ fill: "var(--muted-foreground)", fontSize: 11 }} axisLine={false} tickLine={false} />
          <YAxis domain={[0, 100]} tick={{ fill: "var(--muted-foreground)", fontSize: 11 }} axisLine={false} tickLine={false} unit="%" />
          <Tooltip cursor={{ fill: "var(--muted)" }} content={<ChartTooltip valueFormatter={(v) => `${v}%`} />} />
          <Bar dataKey="rate" name="Attendance rate" fill="var(--chart-1)" radius={[4, 4, 0, 0]} maxBarSize={32} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function CountChart({ data, name }: { data: { label: string; value: number }[]; name: string }) {
  return (
    <div className="h-52 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 10, right: 8, left: -20, bottom: 0 }}>
          <CartesianGrid stroke="var(--border)" vertical={false} />
          <XAxis dataKey="label" tick={{ fill: "var(--muted-foreground)", fontSize: 11 }} axisLine={false} tickLine={false} />
          <YAxis allowDecimals={false} tick={{ fill: "var(--muted-foreground)", fontSize: 11 }} axisLine={false} tickLine={false} />
          <Tooltip cursor={{ fill: "var(--muted)" }} content={<ChartTooltip />} />
          <Bar dataKey="value" name={name} fill="var(--chart-1)" radius={[4, 4, 0, 0]} maxBarSize={28} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
