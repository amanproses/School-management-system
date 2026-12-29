"use client";
import { CircleAlert, Inbox, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { ApiError, messageOf } from "@/lib/api";
import { humanize } from "@/lib/format";
import { cn } from "@/lib/utils";

export function EmptyState({ icon: Icon = Inbox, title, description, action, className }: { icon?: LucideIcon; title: string; description?: string; action?: ReactNode; className?: string }) {
  return (
    <div className={cn("flex flex-col items-center justify-center gap-1.5 tab-in px-6 py-12 text-center", className)}>
      <span className="relative mb-3 flex h-15 w-13 items-center justify-center">
        <span aria-hidden className="absolute inset-0 -rotate-8 rounded-lg border bg-card" />
        <span aria-hidden className="absolute inset-0 rotate-6 rounded-lg border bg-card" />
        <span className="relative flex size-full items-center justify-center overflow-hidden rounded-lg border bg-card text-area shadow-sm"><span aria-hidden className="ruled absolute inset-0 [mask-image:none]" /><Icon aria-hidden className="relative size-5.5" /></span>
      </span>
      <p className="text-sm font-semibold text-foreground">{title}</p>
      {description && <p className="max-w-sm text-sm text-muted-foreground">{description}</p>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}
export function ErrorState({ error, onRetry, className }: { error: unknown; onRetry?: () => void; className?: string }) {
  const requestId = error instanceof ApiError && error.status >= 500 ? error.requestId : undefined;
  return (
    <div role="alert" className={cn("flex flex-col items-center justify-center gap-1.5 tab-in px-6 py-12 text-center", className)}>
      <span className="relative mb-3 flex h-15 w-13 items-center justify-center">
        <span aria-hidden className="absolute inset-0 -rotate-8 rounded-lg border bg-card" />
        <span aria-hidden className="absolute inset-0 rotate-6 rounded-lg border bg-card" />
        <span className="relative flex size-full items-center justify-center overflow-hidden rounded-lg border bg-card text-destructive shadow-sm"><span aria-hidden className="ruled absolute inset-0 [mask-image:none]" /><CircleAlert aria-hidden className="relative size-5.5" /></span>
      </span>
      <p className="text-sm font-semibold text-foreground">{messageOf(error)}</p>
      {requestId && <p className="text-xs text-muted-foreground">Reference: {requestId}</p>}
      {onRetry && <Button variant="outline" size="sm" className="mt-3" onClick={onRetry}>Try again</Button>}
    </div>
  );
}
type Tone = "success" | "warning" | "danger" | "info" | "neutral";
const tones: Record<Tone, string> = {
  success: "border-emerald-500/25 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300",
  warning: "border-amber-500/25 bg-amber-500/10 text-amber-800 dark:text-amber-300",
  danger: "border-rose-500/25 bg-rose-500/10 text-rose-800 dark:text-rose-300",
  info: "border-sky-500/25 bg-sky-500/10 text-sky-800 dark:text-sky-300",
  neutral: "border-border bg-muted text-secondary-foreground",
};
const dots: Record<Tone, string> = {
  success: "bg-emerald-500",
  warning: "bg-amber-500",
  danger: "bg-rose-500",
  info: "bg-sky-500",
  neutral: "bg-muted-foreground",
};
const toneOf: Record<string, Tone> = {
  active: "success", approved: "success", paid: "success", present: "success", published: "success", completed: "success", trial: "info", graded: "success", processed: "success", pass: "success", available: "success", returned: "warning",
  pending: "warning", invited: "warning", partially_paid: "warning", marks_entry: "warning", late: "warning", half_day: "warning", submitted: "info", leave: "info", issued: "info", maintenance: "warning", event: "info", academic: "info", holiday: "warning",
  suspended: "danger", rejected: "danger", overdue: "danger", absent: "danger", expired: "danger", failed: "danger", fail: "danger", lost: "danger", damaged: "danger", urgent: "danger",
};
export const StatusBadge = ({ status, label }: { status: string; label?: string }) => {
  const tone = toneOf[status] ?? "neutral";
  return (
    <span className={cn("inline-flex h-5.5 items-center gap-1.5 rounded-full border px-2 text-xs font-medium whitespace-nowrap", tones[tone])}>
      <span aria-hidden className={cn("size-1.5 rounded-full", dots[tone])} />
      {label ?? humanize(status)}
    </span>
  );
};
