"use client";
import { ArrowRight, type LucideIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { StatusBadge } from "@/components/feedback/states";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";

export interface Lesson { id: string; startsAt: string; endsAt: string; period: string; subject: string; section: string; room: string | null; teacher: string | null }
export interface Notice { id: string; title: string; category: string; publishedAt: string | null }

export function Figure({ label, value, hint, href, icon: Icon, alert }: { label: string; value: string; hint?: string; href: string; icon: LucideIcon; /** Marks a figure that needs attention */ alert?: boolean }) {
  return (
    <Link href={href} className="erp-card group flex flex-col gap-2 rounded-xl p-4 outline-none transition-colors hover:border-primary/40 focus-visible:ring-2 focus-visible:ring-ring">
      <span className="flex items-center justify-between gap-2"><span className="text-xs font-medium text-muted-foreground">{label}</span><Icon aria-hidden className="size-4 shrink-0 text-muted-foreground transition-colors group-hover:text-primary" /></span>
      <span className="text-2xl font-semibold tracking-tight tabular-nums">{value}</span>
      {hint && <span className={cn("text-xs", alert ? "font-medium text-destructive" : "text-muted-foreground")}>{hint}</span>}
    </Link>
  );
}
export function Widget({ title, description, href, link = "Open", className, children }: { title: string; description?: string; href?: string; link?: string; className?: string; children: ReactNode }) {
  return (
    <section aria-label={title} className={cn("erp-card flex min-w-0 flex-col rounded-xl p-4 sm:p-5", className)}>
      <div className="mb-3 flex items-start justify-between gap-3">
        <div><h2 className="text-sm font-semibold">{title}</h2>{description && <p className="text-xs text-muted-foreground">{description}</p>}</div>
        {href && <Link href={href} aria-label={`${link}: ${title}`} className="inline-flex shrink-0 items-center gap-1 rounded text-xs font-medium text-primary outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">{link} <ArrowRight aria-hidden className="size-3" /></Link>}
      </div>
      {children}
    </section>
  );
}
export const Nothing = ({ children }: { children: ReactNode }) => <p className="py-3 text-sm text-muted-foreground">{children}</p>;
/** Rows that open something. `end` sits on the right, such as a date or a badge. */
export function LinkRows({ rows, empty }: { rows: { id: string; href: string; title: string; detail?: ReactNode; end?: ReactNode }[]; empty: string }) {
  if (!rows.length) return <Nothing>{empty}</Nothing>;
  return <ul className="-mx-2">{rows.map((r) => <li key={r.id}><Link href={r.href} className="flex items-center justify-between gap-3 rounded-lg px-2 py-2 text-sm outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"><span className="min-w-0"><span className="block truncate font-medium">{r.title}</span>{r.detail && <span className="block truncate text-xs text-muted-foreground">{r.detail}</span>}</span>{r.end && <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{r.end}</span>}</Link></li>)}</ul>;
}
export function Lessons({ lessons, forTeacher }: { lessons: Lesson[]; forTeacher?: boolean }) {
  if (!lessons.length) return <Nothing>No lessons today.</Nothing>;
  return (
    <ol className="space-y-2.5">{lessons.map((l) => (
      <li key={l.id} className="flex gap-3 text-sm"><span className="w-20 shrink-0 pt-px text-xs text-muted-foreground tabular-nums">{l.startsAt.slice(0, 5)}–{l.endsAt.slice(0, 5)}</span><span className="min-w-0 border-l-2 border-primary/40 pl-3"><span className="block font-medium">{l.subject}</span><span className="block text-xs text-muted-foreground">{[forTeacher ? l.section : l.teacher, l.room].filter(Boolean).join(", ")}</span></span></li>
    ))}</ol>
  );
}
export const Notices = ({ notices, className }: { notices: Notice[]; className?: string }) => (
  <Widget title="Notice board" href="/app/announcements" link="View all" className={className}>
    <LinkRows empty="No notices at the moment." rows={notices.map((n) => ({ id: n.id, href: `/app/announcements/${n.id}`, title: n.title, detail: formatDate(n.publishedAt), end: <StatusBadge status={n.category} /> }))} />
  </Widget>
);
