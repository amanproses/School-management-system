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
    <div role="status" aria-label="Loading" className="flex min-h-dvh flex-col items-center justify-center gap-5 bg-background">
      <div className="relative flex items-center justify-center">
        <motion.div
          animate={{ scale: [1, 1.35, 1], opacity: [0.35, 0.08, 0.35] }}
          transition={{ duration: 2, repeat: Infinity, ease: "easeInOut" }}
          className="absolute size-16 rounded-2xl bg-primary"
        />
        <motion.div
          initial={{ opacity: 0, scale: 0.9 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
          className="brand-gradient relative flex size-13 items-center justify-center rounded-2xl text-white shadow-lg shadow-primary/30"
        >
          <GraduationCap className="size-6" />
        </motion.div>
      </div>
      <div className="flex flex-col items-center gap-2">
        <div className="h-1 w-36 overflow-hidden rounded-full bg-border">
          <motion.div
            className="shimmer-bar h-full w-1/2 rounded-full"
            animate={{ x: ["-100%", "220%"] }}
            transition={{ duration: 1.2, repeat: Infinity, ease: "easeInOut" }}
          />
        </div>
        <span className="text-xs font-medium tracking-wide text-muted-foreground">Loading workspace…</span>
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
      <div className="space-y-2">
        <Skeleton className="h-7 w-52 rounded-lg" />
        <Skeleton className="h-4 w-72 rounded-md" />
      </div>
      <Skeleton className="h-11 w-full rounded-xl" />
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
    <div role="status" aria-label="Loading dashboard" className="space-y-5">
      <Skeleton className="h-36 w-full rounded-2xl" />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-28 rounded-xl" />)}</div>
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
