"use client";
import { CircleAlert, Inbox, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { ApiError, messageOf } from "@/lib/api";
import { humanize } from "@/lib/format";
import { cn } from "@/lib/utils";

export function EmptyState({ icon: Icon = Inbox, title, description, action, className }: { icon?: LucideIcon; title: string; description?: string; action?: ReactNode; className?: string }) {
  return (
    <div className={cn("flex flex-col items-center justify-center gap-1 px-6 py-14 text-center", className)}>
      <Icon aria-hidden className="mb-2 size-6 text-muted-foreground" />
      <p className="text-sm font-medium">{title}</p>
      {description && <p className="max-w-sm text-sm text-muted-foreground">{description}</p>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}
export function ErrorState({ error, onRetry, className }: { error: unknown; onRetry?: () => void; className?: string }) {
  const requestId = error instanceof ApiError && error.status >= 500 ? error.requestId : undefined;
  return (
    <div role="alert" className={cn("flex flex-col items-center justify-center gap-1 px-6 py-14 text-center", className)}>
      <CircleAlert aria-hidden className="mb-2 size-6 text-destructive" />
      <p className="text-sm font-medium">{messageOf(error)}</p>
      {requestId && <p className="text-xs text-muted-foreground">Reference: {requestId}</p>}
      {onRetry && <Button variant="outline" size="sm" className="mt-3" onClick={onRetry}>Try again</Button>}
    </div>
  );
}
type Tone = "success" | "warning" | "danger" | "info" | "neutral";
const tones: Record<Tone, string> = {
  success: "border-success/25 bg-success/8 text-success",
  warning: "border-warning/25 bg-warning/8 text-warning",
  danger: "border-destructive/25 bg-destructive/8 text-red-700",
  info: "border-info/25 bg-info/8 text-info",
  neutral: "border-border bg-muted text-secondary-foreground",
};
const toneOf: Record<string, Tone> = {
  active: "success", approved: "success", paid: "success", present: "success", published: "success", completed: "success", trial: "info", graded: "success", processed: "success", pass: "success", available: "success", returned: "warning",
  pending: "warning", invited: "warning", partially_paid: "warning", marks_entry: "warning", late: "warning", half_day: "warning", submitted: "info", leave: "info", issued: "info", maintenance: "warning", event: "info", academic: "info", holiday: "warning",
  suspended: "danger", rejected: "danger", overdue: "danger", absent: "danger", expired: "danger", failed: "danger", fail: "danger", lost: "danger", damaged: "danger", urgent: "danger",
};
export const StatusBadge = ({ status, label }: { status: string; label?: string }) => (
  <span className={cn("inline-flex h-5 items-center rounded-full border px-2 text-xs font-medium whitespace-nowrap", tones[toneOf[status] ?? "neutral"])}>{label ?? humanize(status)}</span>
);
