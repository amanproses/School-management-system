"use client";
import { ArrowRight, Megaphone, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useSyncExternalStore, type ReactNode } from "react";
import { StatusBadge } from "@/components/feedback/states";
import type { Area } from "@/components/layout/navigation";
import { DateLeaf } from "@/components/visual/figures";
import { cn } from "@/lib/utils";

export interface Lesson { id: string; startsAt: string; endsAt: string; period: string; subject: string; section: string; room: string | null; teacher: string | null }
export interface Notice { id: string; title: string; category: string; publishedAt: string | null }

/** A dashboard card. `area` gives it the colour of the module it belongs to. */
export function Widget({ title, description, href, link = "Open", area, icon: Icon, className, children }: { title: string; description?: string; href?: string; link?: string; area?: Area; icon?: LucideIcon; className?: string; children: ReactNode }) {
  return (
    <section aria-label={title} data-area={area} className={cn("erp-card flex min-w-0 flex-col rounded-xl p-4", className)}>
      <div className="mb-3.5 flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          {Icon ? <span aria-hidden className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-area/12 text-area"><Icon className="size-4" /></span> : <span aria-hidden className="h-4 w-1 shrink-0 rounded-full bg-area" />}
          <div className="min-w-0"><h2 className="text-[15px] leading-tight font-semibold">{title}</h2>{description && <p className="text-xs text-muted-foreground">{description}</p>}</div>
        </div>
        {href && <Link href={href} aria-label={`${link}: ${title}`} className="group/more inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-1 text-xs font-semibold text-area outline-none hover:bg-area/10 focus-visible:ring-2 focus-visible:ring-ring">{link} <ArrowRight aria-hidden className="size-3 transition-transform group-hover/more:translate-x-0.5" /></Link>}
      </div>
      {children}
    </section>
  );
}
export const Nothing = ({ children }: { children: ReactNode }) => <p className="flex flex-1 items-center justify-center rounded-lg border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">{children}</p>;
/** Rows that open something. `start` is a small mark, `end` sits on the right, such as a date or a badge. */
export function LinkRows({ rows, empty }: { rows: { id: string; href: string; title: string; detail?: ReactNode; start?: ReactNode; end?: ReactNode }[]; empty: string }) {
  if (!rows.length) return <Nothing>{empty}</Nothing>;
  return <ul className="-mx-2">{rows.map((r) => <li key={r.id}><Link href={r.href} className="flex items-center gap-3 rounded-lg px-2 py-2 text-sm outline-none transition-colors hover:bg-area/7 focus-visible:ring-2 focus-visible:ring-ring">{r.start}<span className="min-w-0 flex-1"><span className="block truncate font-medium">{r.title}</span>{r.detail && <span className="block truncate text-xs text-muted-foreground">{r.detail}</span>}</span>{r.end && <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{r.end}</span>}</Link></li>)}</ul>;
}
const clock = () => new Date().toTimeString().slice(0, 5);
const everyMinute = (fn: () => void) => { const t = setInterval(fn, 60_000); return () => clearInterval(t); };
/** The day as a line of lessons. The one going on now is filled in, and past ones step back. */
export function Lessons({ lessons, forTeacher }: { lessons: Lesson[]; forTeacher?: boolean }) {
  const now = useSyncExternalStore(everyMinute, clock, () => "00:00");
  if (!lessons.length) return <Nothing>No lessons today.</Nothing>;
  return (
    <ol className="stagger">{lessons.map((l, i) => {
      const [from, to] = [l.startsAt.slice(0, 5), l.endsAt.slice(0, 5)];
      const current = from <= now && now < to;
      return (
        <li key={l.id} className="flex gap-3 text-sm">
          <span className="w-10 shrink-0 pt-2 text-right text-xs leading-tight text-muted-foreground tabular-nums">{from}<br />{to}</span>
          <span aria-hidden className="relative flex w-3 shrink-0 justify-center"><span className={cn("absolute w-px bg-border", i === 0 ? "top-3.5" : "top-0", i === lessons.length - 1 ? "h-3.5" : "bottom-0")} /><span className={cn("relative mt-2.5 size-3 rounded-full border-2 border-card", current ? "bg-marigold ring-3 ring-marigold/30" : to <= now ? "bg-muted-foreground/50" : "bg-area")} /></span>
          <span className={cn("mb-1.5 min-w-0 flex-1 rounded-lg px-3 py-1.5", current ? "bg-area/12" : "bg-muted/60")}><span className="flex items-center justify-between gap-2 font-medium"><span className="truncate">{l.subject}</span>{current && <span className="shrink-0 text-xs font-semibold text-area">Now</span>}</span><span className="block truncate text-xs text-muted-foreground">{[forTeacher ? l.section : l.teacher, l.room].filter(Boolean).join(", ")}</span></span>
        </li>
      );
    })}</ol>
  );
}
export const Notices = ({ notices, className }: { notices: Notice[]; className?: string }) => (
  <Widget title="Notice board" area="campus" icon={Megaphone} href="/app/announcements" link="View all" className={className}>
    <LinkRows empty="No notices at the moment." rows={notices.map((n) => ({ id: n.id, href: `/app/announcements/${n.id}`, title: n.title, start: n.publishedAt ? <DateLeaf date={n.publishedAt} /> : undefined, end: <StatusBadge status={n.category} /> }))} />
  </Widget>
);
