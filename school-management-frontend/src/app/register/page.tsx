import { GraduationCap } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { RegisterForm } from "@/features/registration/register-form";

export const metadata: Metadata = { title: "Register your school" };
export default function Page() {
  return (
    <main className="relative min-h-dvh px-4 py-6 sm:py-10">
      <div aria-hidden className="pointer-events-none fixed inset-0 overflow-hidden">
        <div className="animate-pulse-glow absolute -top-28 left-1/4 size-96 rounded-full bg-primary/10 blur-3xl dark:bg-primary/18" />
        <div className="animate-pulse-glow absolute right-1/4 -bottom-28 size-80 rounded-full bg-brand-cyan/10 blur-3xl dark:bg-brand-cyan/14" />
      </div>
      <div className="relative mx-auto w-full max-w-2xl">
        <div className="mb-6 flex items-center justify-between gap-3">
          <Link href="/login" className="flex items-center gap-3 outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-lg">
            <span className="brand-gradient flex size-10 items-center justify-center rounded-xl text-white shadow-md shadow-primary/25">
              <GraduationCap className="size-5.5" />
            </span>
            <div>
              <span className="block text-sm font-bold tracking-tight text-foreground">PreSkool SMS</span>
              <span className="block text-xs text-muted-foreground">School Registration</span>
            </div>
          </Link>
          <ThemeToggle variant="outline" className="bg-card/80 backdrop-blur-md" />
        </div>
        <div className="glass-panel overflow-hidden rounded-2xl border border-border/80 shadow-xl shadow-slate-900/5 dark:shadow-black/45">
          <div aria-hidden className="shimmer-bar h-1 w-full" />
          <div className="p-5 sm:p-7">
            <RegisterForm />
          </div>
        </div>
      </div>
    </main>
  );
}
