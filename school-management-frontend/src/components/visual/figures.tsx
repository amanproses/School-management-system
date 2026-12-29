"use client";
import { ArrowUpRight, type LucideIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { CountUp } from "./count-up";

export type Tone = "area" | "good" | "warn" | "bad";
const fills: Record<Tone, string> = { area: "bg-area", good: "bg-success", warn: "bg-warning", bad: "bg-destructive" };
const strokes: Record<Tone, string> = { area: "stroke-area", good: "stroke-success", warn: "stroke-warning", bad: "stroke-destructive" };
export const clampPercent = (n: number) => Math.max(0, Math.min(100, n));
export const share = (part: number, whole: number) => (whole > 0 ? clampPercent((part / whole) * 100) : 0);

/** A thin bar for one share of a whole. Say the figure in text beside it, or give it a label. */
export function Meter({ value, tone = "area", label, className }: { /** 0 to 100 */ value: number; tone?: Tone; label?: string; className?: string }) {
  return (
    <span {...(label ? { role: "meter", "aria-label": label, "aria-valuenow": Math.round(value), "aria-valuemin": 0, "aria-valuemax": 100 } : { "aria-hidden": true })} className={cn("block h-1.5 w-full overflow-hidden rounded-full", tone === "area" ? "bg-area/15" : "bg-muted", className)}>
      <span className={cn("grow-x block h-full rounded-full transition-[width] duration-500", fills[tone])} style={{ width: `${clampPercent(value)}%` }} />
    </span>
  );
}
/** A share of a whole as a ring, with whatever belongs in the middle. */
export function Ring({ value, size = 64, stroke = 6, tone = "area", children, className }: { value: number; size?: number; stroke?: number; tone?: Tone; children?: ReactNode; className?: string }) {
  const r = (size - stroke) / 2;
  const around = 2 * Math.PI * r;
  return (
    <span className={cn("relative inline-flex shrink-0 items-center justify-center", className)} style={{ width: size, height: size }}>
      <svg aria-hidden width={size} height={size} className="absolute inset-0 -rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} className="stroke-muted" />
        {value > 0 && <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} strokeLinecap="round" strokeDasharray={around} strokeDashoffset={around * (1 - clampPercent(value) / 100)} className={cn("draw-ring transition-[stroke-dashoffset] duration-500", strokes[tone])} style={{ "--around": around } as React.CSSProperties} />}
      </svg>
      <span className="relative text-center">{children}</span>
    </span>
  );
}

interface StatProps { label: string; value: string; hint?: ReactNode; icon?: LucideIcon; area?: string; tone?: Tone; /** Shows how far a figure is, 0 to 100 */ meter?: number; href?: string; /** The hint needs attention */ alert?: boolean; className?: string }
/** One headline figure. With `href` the whole tile opens the page behind it. */
export function Stat({ label, value, hint, icon: Icon, area, tone = "area", meter, href, alert, className }: StatProps) {
  const body = (
    <>
      <span className="flex items-start justify-between gap-2">
        <span className="text-[13px] leading-snug font-medium text-muted-foreground">{label}</span>
        {Icon && <span aria-hidden className="flex size-8.5 shrink-0 items-center justify-center rounded-lg bg-area/12 text-area transition-colors duration-200 group-hover/stat:bg-area group-hover/stat:text-area-contrast"><Icon className="size-4.5" /></span>}
      </span>
      <span className={cn("text-[1.65rem] leading-tight font-semibold tracking-tight text-foreground", tone === "good" && "text-success", tone === "warn" && "text-warning", tone === "bad" && "text-destructive")}><CountUp value={value} /></span>
      {meter !== undefined && <Meter value={meter} tone={tone} className="my-0.5" />}
      {hint && <span className={cn("flex items-center gap-1.5 text-xs", alert ? "font-medium text-destructive" : "text-muted-foreground")}>{alert && <span aria-hidden className="size-1.5 rounded-full bg-destructive" />}{hint}</span>}
      {href && <ArrowUpRight aria-hidden className="absolute right-3 bottom-3 size-4 translate-y-1 text-area opacity-0 transition-all duration-200 group-hover/stat:translate-y-0 group-hover/stat:opacity-100" />}
    </>
  );
  const look = cn("group/stat relative flex min-w-0 flex-col gap-1 overflow-hidden rounded-xl p-4", className);
  return href ? <Link href={href} data-area={area} className={cn("erp-card-interactive outline-none focus-visible:ring-2 focus-visible:ring-ring", look)}>{body}</Link> : <div data-area={area} className={cn("erp-card", look)}>{body}</div>;
}
export const StatRow = ({ label = "Key figures", children, className }: { label?: string; children: ReactNode; className?: string }) => <section aria-label={label} className={cn("stagger grid grid-cols-2 gap-3 lg:grid-cols-4", className)}>{children}</section>;

/** A calendar leaf for the date of an event. Screen readers get the whole date. */
export function DateLeaf({ date, className }: { date: string; className?: string }) {
  const d = new Date(`${date.slice(0, 10)}T00:00:00Z`);
  const part = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-IN", { ...o, timeZone: "UTC" }).format(d);
  return <span title={formatDate(date)} className={cn("flex w-11 shrink-0 flex-col overflow-hidden rounded-lg border bg-card text-center leading-none", className)}><span className="sr-only">{formatDate(date)}</span><span aria-hidden className="bg-area py-1 text-[10px] font-semibold text-area-contrast">{part({ month: "short" })}</span><span aria-hidden className="py-1.5 text-base font-semibold text-foreground tabular-nums">{part({ day: "numeric" })}</span></span>;
}

/** Named shares, one bar each. Easier to compare than columns when the names are long, and readable without hovering. */
export function MeterList({ items, empty }: { items: { id: string; label: ReactNode; /** 0 to 100 */ value: number; text: string; tone?: Tone; note?: string }[]; empty?: string }) {
  if (!items.length) return empty ? <p className="py-3 text-sm text-muted-foreground">{empty}</p> : null;
  return (
    <ul className="space-y-3">{items.map((i) => (
      <li key={i.id} className="group/meter text-sm">
        <span className="mb-1.5 flex items-baseline justify-between gap-3"><span className="min-w-0 truncate">{i.label}{i.note && <span className="ml-2 text-xs text-muted-foreground">{i.note}</span>}</span><span className="shrink-0 font-semibold tabular-nums">{i.text}</span></span>
        <Meter value={i.value} tone={i.tone} className="h-2" />
      </li>
    ))}</ul>
  );
}
/** One whole split into named parts, with its legend. Parts at zero stay in the legend. */
export function SplitBar({ parts, label }: { label: string; parts: { name: string; value: number; text: string; color: string }[] }) {
  const total = parts.reduce((n, p) => n + p.value, 0);
  return (
    <div>
      <div role="img" aria-label={`${label}: ${parts.map((p) => `${p.name} ${p.text}`).join(", ")}`} className="grow-x flex h-2.5 gap-0.5 overflow-hidden rounded-full">
        {total > 0 ? parts.filter((p) => p.value > 0).map((p) => <span key={p.name} title={`${p.name}: ${p.text}`} style={{ width: `${(p.value / total) * 100}%`, background: p.color }} />) : <span className="w-full bg-muted" />}
      </div>
      <dl className="mt-3 grid grid-cols-[repeat(auto-fit,minmax(7.5rem,1fr))] gap-3 text-sm">{parts.map((p) => <div key={p.name}><dt className="flex items-center gap-1.5 text-xs text-muted-foreground"><span aria-hidden className="size-2 rounded-full" style={{ background: p.color }} />{p.name}</dt><dd className="mt-0.5 font-semibold tabular-nums">{p.text}</dd></div>)}</dl>
    </div>
  );
}
