"use client";
import { motion } from "framer-motion";
import { GraduationCap, LoaderCircle } from "lucide-react";
import type { ComponentProps } from "react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/** First load of the application only. */
export function AppLoader() {
  return (
    <div role="status" aria-label="Loading" className="flex min-h-dvh flex-col items-center justify-center gap-4">
      <motion.div initial={{ opacity: 0, scale: 0.94 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.25 }} className="flex size-11 items-center justify-center rounded-lg bg-primary text-primary-foreground">
        <GraduationCap className="size-5" />
      </motion.div>
      <div className="h-0.5 w-32 overflow-hidden rounded-full bg-border">
        <motion.div className="h-full w-1/3 rounded-full bg-primary" animate={{ x: ["-100%", "300%"] }} transition={{ duration: 1.1, repeat: Infinity, ease: "easeInOut" }} />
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
      <Skeleton className="h-6 w-48" />
      <Skeleton className="h-9 w-full" />
      <Skeleton className="h-80 w-full" />
    </div>
  );
}
export function FormSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div role="status" aria-label="Loading form" className="space-y-4">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="space-y-2">
          <Skeleton className="h-3 w-24" />
          <Skeleton className="h-8 w-full" />
        </div>
      ))}
    </div>
  );
}
export function DashboardSkeleton() {
  return (
    <div role="status" aria-label="Loading dashboard" className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-20" />)}</div>
      <div className="grid gap-3 lg:grid-cols-3"><ChartSkeleton className="lg:col-span-2" /><Skeleton className="h-64" /></div>
    </div>
  );
}
export function ChartSkeleton({ className }: { className?: string }) {
  return (
    <div role="status" aria-label="Loading chart" className={cn("flex h-64 items-end gap-3 rounded-lg border bg-card p-4", className)}>
      {[45, 70, 55, 85, 60, 75, 50].map((h, i) => <Skeleton key={i} className="flex-1" style={{ height: `${h}%` }} />)}
    </div>
  );
}
