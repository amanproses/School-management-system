"use client";
import { LoaderCircle } from "lucide-react";
import type { ComponentProps } from "react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/** First load of the application only. */
export function AppLoader() {
  return (
    <div role="status" aria-label="Loading" className="flex min-h-dvh flex-col items-center justify-center gap-5 bg-background">
      {/* An open book whose page keeps turning. */}
      <div aria-hidden className="relative flex h-14 w-20 [perspective:320px]">
        <span className="h-full w-1/2 rounded-l-lg border border-r-0 bg-card shadow-card" />
        <span className="h-full w-1/2 rounded-r-lg border border-l-border bg-card shadow-card" />
        <span className="page-turn absolute inset-y-0 left-1/2 w-1/2 rounded-r-lg bg-marigold" />
        <span className="page-turn absolute inset-y-0 left-1/2 w-1/2 rounded-r-lg bg-primary [animation-delay:0.75s]" />
      </div>
      <div className="flex flex-col items-center gap-2">
        <span className="text-sm font-medium text-muted-foreground">Opening your school…</span>
      </div>
    </div>
  );
}
export const Spinner = ({ className }: { className?: string }) => <LoaderCircle aria-hidden className={cn("size-4 animate-spin", className)} />;

export function LoadingButton({ loading, children, disabled, ...props }: ComponentProps<typeof Button> & { loading?: boolean }) {
  return (
    <Button disabled={disabled || loading} aria-busy={loading || undefined} {...props}>
      {loading && <Spinner />}
      {children}
    </Button>
  );
}
export function PageSkeleton() {
  return (
    <div role="status" aria-label="Loading page" className="space-y-4">
      <div className="erp-card relative flex items-center gap-4 overflow-hidden rounded-xl py-3.5 pr-4 pl-5.5"><span aria-hidden className="absolute inset-y-0 left-0 w-1.5 bg-area" /><Skeleton className="size-11 rounded-xl" /><div className="space-y-2"><Skeleton className="h-5 w-52" /><Skeleton className="h-3.5 w-72 max-w-[50vw]" /></div></div>
      <Skeleton className="h-80 w-full rounded-xl" />
    </div>
  );
}
export function FormSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div role="status" aria-label="Loading form" className="space-y-4">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="space-y-2">
          <Skeleton className="h-3 w-24 rounded" />
          <Skeleton className="h-9 w-full rounded-lg" />
        </div>
      ))}
    </div>
  );
}
export function DashboardSkeleton() {
  return (
    <div role="status" aria-label="Loading dashboard" className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{Array.from({ length: 4 }, (_, i) => <div key={i} className="erp-card space-y-3 rounded-xl p-4"><Skeleton className="h-3.5 w-2/3" /><Skeleton className="h-7 w-1/2" /><Skeleton className="h-3 w-3/4" /></div>)}</div>
      <div className="grid gap-4 lg:grid-cols-3"><ChartSkeleton className="lg:col-span-2" /><Skeleton className="h-72 rounded-xl" /></div>
    </div>
  );
}
export function ChartSkeleton({ className }: { className?: string }) {
  return (
    <div role="status" aria-label="Loading chart" className={cn("erp-card flex h-72 items-end gap-3 rounded-xl p-5", className)}>
      {[45, 70, 55, 85, 60, 75, 50].map((h, i) => <Skeleton key={i} className="flex-1 rounded-t-md" style={{ height: `${h}%` }} />)}
    </div>
  );
}
