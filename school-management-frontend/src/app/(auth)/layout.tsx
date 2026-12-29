"use client";
import gsap from "gsap";
import { BookOpenCheck, CalendarCheck2, GraduationCap, Users, Wallet } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";
import { AuthScene } from "@/components/auth/auth-scene";
import { ThemeToggle } from "@/components/layout/theme-toggle";

const features = [
  { icon: CalendarCheck2, title: "Attendance", text: "Marked by section, visible to parents the same day" },
  { icon: Wallet, title: "Fees", text: "Invoices, online payments and receipts" },
  { icon: BookOpenCheck, title: "Examinations", text: "Marks, review and printed report cards" },
  { icon: Users, title: "Portals", text: "One sign-in for staff, parents and students" },
];
export default function AuthLayout({ children }: { children: ReactNode }) {
  const heroRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const ctx = gsap.context(() => {
      if (heroRef.current) {
        gsap.from("[data-hero-stagger]", {
          y: 22,
          opacity: 0,
          duration: 0.72,
          stagger: 0.09,
          ease: "power3.out",
          clearProps: "transform",
        });
      }
      if (cardRef.current) {
        gsap.from(cardRef.current, {
          y: 24,
          opacity: 0,
          scale: 0.985,
          duration: 0.65,
          ease: "power3.out",
          clearProps: "transform",
        });
      }
    });
    return () => ctx.revert();
  }, []);

  return (
    <main className="relative flex min-h-dvh w-full overflow-x-clip bg-background">
      {/* Subtle theme-aware ambient glow behind form panel */}
      <div
        aria-hidden
        className="pointer-events-none fixed inset-0 overflow-hidden lg:left-[54%]"
      >
        <div className="animate-pulse-glow absolute -top-28 -right-24 size-96 rounded-full bg-primary/12 blur-3xl dark:bg-primary/20" />
        <div className="animate-pulse-glow absolute -bottom-28 -left-24 size-80 rounded-full bg-brand-cyan/10 blur-3xl dark:bg-brand-cyan/15" />
      </div>

      {/* Split-screen Left Interactive 3D Showcase (Desktop) */}
      <section
        ref={heroRef}
        aria-label="Platform highlights"
        className="brand-gradient relative hidden w-[54%] flex-col justify-between overflow-hidden p-10 text-white lg:flex xl:p-14"
      >
        {/* Architectural grid pattern */}
        <div aria-hidden className="auth-grid-pattern pointer-events-none absolute inset-0" />
        {/* Soft luminous orbs */}
        <div aria-hidden className="pointer-events-none absolute -top-24 -left-24 size-96 rounded-full bg-white/10 blur-3xl" />
        <div aria-hidden className="pointer-events-none absolute right-0 bottom-0 size-80 rounded-full bg-cyan-300/20 blur-3xl" />
        {/* Interactive Three.js 3D Constellation Scene */}
        <AuthScene />

        {/* Top Brand Mark */}
        <div data-hero-stagger className="relative z-10 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <span className="flex size-10 items-center justify-center rounded-xl border border-white/25 bg-white/15 shadow-lg backdrop-blur-md">
              <GraduationCap className="size-5.5 text-white" />
            </span>
            <div>
              <p className="text-base font-bold tracking-tight text-white">PreSkool SMS</p>
              <p className="text-xs text-indigo-100/85">School &amp; College ERP</p>
            </div>
          </div>
        </div>

        {/* Center Headline & Floating Glassmorphic Preview Cards */}
        <div className="relative z-10 my-auto space-y-8 py-8">
          <div className="max-w-lg space-y-4">
            <h2
              data-hero-stagger
              className="text-3xl leading-[1.15] font-bold tracking-tight text-white xl:text-4xl"
            >
              Everything your school does, in one place.
            </h2>
            <p
              data-hero-stagger
              className="text-sm leading-relaxed text-indigo-100/90 xl:text-base"
            >
              Admissions, timetables, homework, library, transport and reports for staff, parents and students.
            </p>
          </div>

          <ul data-hero-stagger className="grid max-w-lg gap-x-8 gap-y-4 sm:grid-cols-2">
            {features.map(({ icon: Icon, title, text }) => (
              <li key={title} className="flex gap-3">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-white/20 bg-white/10"><Icon aria-hidden className="size-4.5" /></span>
                <span><span className="block text-sm font-semibold">{title}</span><span className="block text-xs leading-relaxed text-indigo-100/85">{text}</span></span>
              </li>
            ))}
          </ul>
        </div>

        <p data-hero-stagger className="relative z-10 text-xs text-indigo-100/80">Each person sees only what their role allows.</p>
      </section>

      {/* Right Auth Form Panel */}
      <section className="relative z-10 flex w-full flex-1 flex-col items-center justify-center p-4 sm:p-8 lg:w-[46%]">
        {/* Top-right Theme Toggle */}
        <div className="absolute top-4 right-4 sm:top-6 sm:right-6">
          <ThemeToggle variant="outline" className="bg-card/80 backdrop-blur-md" />
        </div>

        <div className="w-full max-w-[420px]">
          {/* Mobile Brand Lockup */}
          <div className="mb-6 flex items-center justify-center gap-3 lg:hidden">
            <span className="brand-gradient flex size-10 items-center justify-center rounded-xl text-white shadow-md shadow-primary/25">
              <GraduationCap className="size-5.5" />
            </span>
            <div>
              <p className="text-base font-bold tracking-tight text-foreground">PreSkool SMS</p>
              <p className="text-xs text-muted-foreground">School &amp; College ERP</p>
            </div>
          </div>

          {/* Elevated Glass Card */}
          <div
            ref={cardRef}
            className="glass-panel relative overflow-hidden rounded-2xl border border-border/80 shadow-xl shadow-slate-900/6 dark:shadow-black/50"
          >
            {/* Animated gradient shimmer bar */}
            <div aria-hidden className="shimmer-bar h-1 w-full" />
            <div className="p-6 sm:p-8">{children}</div>
          </div>

        </div>
      </section>
    </main>
  );
}
