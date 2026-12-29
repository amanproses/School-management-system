"use client";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { formatMoney, formatMonth, shortMoney } from "@/lib/format";
import { MeterList } from "@/components/visual/figures";
import { CountUp } from "@/components/visual/count-up";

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

const tick = { fill: "var(--muted-foreground)", fontSize: 11 };
const motion = { animationDuration: 900, animationEasing: "ease-out" } as const;
/** Today's attendance as one ring with its figures beside it. */
export function AttendanceDonut({ present, absent, leave, rate }: { present: number; absent: number; leave: number; rate: number | null }) {
  const parts = [{ name: "Present", value: present, color: "var(--success)" }, { name: "Absent", value: absent, color: "var(--destructive)" }, { name: "On leave", value: leave, color: "var(--muted-foreground)" }];
  const marked = present + absent + leave > 0;
  return (
    <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-3 py-2">
      <div className="relative size-36 shrink-0" aria-hidden>
        <PieChart width={144} height={144} accessibilityLayer={false}>
          <Pie data={marked ? parts.filter((p) => p.value) : [{ name: "Not marked", value: 1, color: "var(--border)" }]} dataKey="value" nameKey="name" innerRadius={52} outerRadius={68} stroke="var(--card)" strokeWidth={marked ? 2 : 0} startAngle={90} endAngle={-270} cornerRadius={marked ? 3 : 0} {...motion} isAnimationActive={marked && "auto"}>
            {(marked ? parts.filter((p) => p.value) : [{ name: "Not marked", color: "var(--border)" }]).map((p) => <Cell key={p.name} fill={p.color} />)}
          </Pie>
        </PieChart>
        <span className="absolute inset-0 flex flex-col items-center justify-center"><span className="text-2xl font-semibold tabular-nums"><CountUp value={rate === null ? "–" : `${Math.round(rate)}%`} /></span><span className="text-xs text-muted-foreground">{marked ? "present" : "not marked"}</span></span>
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
/** One series of columns. The highest one carries its value, the others show theirs on hover. */
function Columns({ data, x, y, name, format = String, axis = format, height, left = 40 }: { data: Record<string, unknown>[]; x: string; y: string; name: string; format?: (v: number) => string; axis?: (v: number) => string; height: string; left?: number }) {
  const top = Math.max(...data.map((d) => Number(d[y])));
  const peak = top > 0 ? data.findIndex((d) => Number(d[y]) === top) : -1;
  return (
    <div className={`${height} w-full`}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 22, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid stroke="var(--border)" vertical={false} />
          <XAxis dataKey={x} tick={tick} axisLine={{ stroke: "var(--border)" }} tickLine={false} tickMargin={8} />
          <YAxis tick={tick} axisLine={false} tickLine={false} width={left} allowDecimals={false} tickFormatter={axis} />
          <Tooltip cursor={{ fill: "var(--muted)", opacity: 0.7 }} content={<ChartTooltip valueFormatter={(v) => format(v)} />} />
          <Bar dataKey={y} name={name} fill="var(--chart-1)" radius={[4, 4, 0, 0]} maxBarSize={24} activeBar={{ fillOpacity: 0.8 }} {...motion}>
            <LabelList dataKey={y} content={(p) => (p.index === peak ? <text x={Number(p.x) + Number(p.width) / 2} y={Number(p.y) - 7} textAnchor="middle" fill="var(--foreground)" fontSize={11} fontWeight={600}>{axis(top)}</text> : null)} />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
export function FeeCollectionChart({ data, currency, locale }: { data: { month: string; total: string }[]; currency?: string; locale?: string }) {
  return <Columns data={everyMonth(data).map((d) => ({ ...d, month: formatMonth(d.month, locale) }))} x="month" y="total" name="Collected" height="h-60" left={56} format={(v) => formatMoney(String(v), currency, locale)} axis={(v) => shortMoney(v, currency, locale)} />;
}
export const CountChart = ({ data, name }: { data: { label: string; value: number }[]; name: string }) => <Columns data={data} x="label" y="value" name={name} height="h-56" />;

export function ClassDistributionChart({ data }: { data: { className: string; total: number; male: number; female: number }[] }) {
  // Students without a recorded gender still count, or the bars would fall short of the class totals.
  const rows = data.map((d) => ({ ...d, other: Math.max(0, Number(d.total) - Number(d.male) - Number(d.female)) }));
  const others = rows.some((r) => r.other > 0);
  return (
    <>
      <p className="mb-1 flex gap-4 text-xs text-muted-foreground"><span className="inline-flex items-center gap-1.5"><span aria-hidden className="size-2 rounded-full bg-chart-1" /> Male</span><span className="inline-flex items-center gap-1.5"><span aria-hidden className="size-2 rounded-full bg-chart-2" /> Female</span>{others && <span className="inline-flex items-center gap-1.5"><span aria-hidden className="size-2 rounded-full bg-muted-foreground" /> Not recorded</span>}</p>
      <div className="h-60 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={rows} margin={{ top: 12, right: 8, left: 0, bottom: 0 }}>
            <CartesianGrid stroke="var(--border)" vertical={false} />
            <XAxis dataKey="className" tick={tick} axisLine={{ stroke: "var(--border)" }} tickLine={false} tickMargin={8} />
            <YAxis tick={tick} axisLine={false} tickLine={false} allowDecimals={false} width={32} />
            <Tooltip cursor={{ fill: "var(--muted)", opacity: 0.7 }} content={<ChartTooltip />} />
            <Bar dataKey="male" name="Male" stackId="a" fill="var(--chart-1)" stroke="var(--card)" strokeWidth={2} maxBarSize={24} {...motion} />
            <Bar dataKey="female" name="Female" stackId="a" fill="var(--chart-2)" stroke="var(--card)" strokeWidth={2} radius={others ? 0 : [4, 4, 0, 0]} maxBarSize={24} {...motion} />
            {others && <Bar dataKey="other" name="Not recorded" stackId="a" fill="var(--muted-foreground)" stroke="var(--card)" strokeWidth={2} radius={[4, 4, 0, 0]} maxBarSize={24} {...motion} />}
          </BarChart>
        </ResponsiveContainer>
      </div>
    </>
  );
}
/** Attendance of each class. Below 75% is marked, in words as well as colour. */
export const AttendanceByClass = ({ data }: { data: { className: string; rate: number }[] }) => <MeterList items={data.map((d) => ({ id: d.className, label: d.className, value: Number(d.rate), text: `${d.rate}%`, tone: Number(d.rate) < 75 ? "bad" : "area", note: Number(d.rate) < 75 ? "low" : undefined }))} />;
