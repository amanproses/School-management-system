"use client";
import gsap from "gsap";
import { BookOpenCheck, CalendarCheck2, GraduationCap, Users, Wallet } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";
import { SchoolArt } from "@/components/visual/school-art";
import { ThemeToggle } from "@/components/layout/theme-toggle";

const features = [
  { icon: CalendarCheck2, title: "Attendance", area: "classroom", text: "Marked by section, visible to parents the same day" },
  { icon: Wallet, title: "Fees", area: "fees", text: "Invoices, online payments and receipts" },
  { icon: BookOpenCheck, title: "Examinations", area: "exams", text: "Marks, review and printed report cards" },
  { icon: Users, title: "Portals", area: "people", text: "One sign-in for staff, parents and students" },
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
      {/* Split-screen Left showcase (Desktop) */}
      <section
        ref={heroRef}
        aria-label="Platform highlights"
        className="on-ink bg-ink relative hidden w-[54%] flex-col justify-between overflow-hidden p-10 text-white lg:sticky lg:top-0 lg:flex lg:h-dvh xl:p-14"
      >
        <div aria-hidden className="squared pointer-events-none absolute inset-0" />
        {/* Top Brand Mark */}
        <div data-hero-stagger className="relative z-10 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <span className="flex size-10 items-center justify-center rounded-xl bg-marigold text-ink">
              <GraduationCap className="size-5.5" />
            </span>
            <div>
              <p className="text-base font-bold tracking-tight text-white">PreSkool SMS</p>
              <p className="text-xs text-white/75">School &amp; College ERP</p>
            </div>
          </div>
        </div>

        {/* Headline and what is inside */}
        <div className="relative z-10 pt-10">
          <div className="max-w-lg space-y-4">
            <h2
              data-hero-stagger
              className="text-3xl leading-[1.15] font-heading font-semibold tracking-tight text-white xl:text-[2.75rem]"
            >
              Everything your school does, in one place.
            </h2>
            <p
              data-hero-stagger
              className="text-sm leading-relaxed text-white/80 xl:text-base"
            >
              Admissions, timetables, homework, library, transport and reports for staff, parents and students.
            </p>
          </div>
        </div>

        <SchoolArt className="relative -mx-10 min-h-0 flex-1 xl:-mx-14" scale={1.4} />
        <ul data-hero-stagger className="grid gap-x-8 gap-y-4 relative z-10 grid-cols-2">
            {features.map(({ icon: Icon, title, text, area }) => (
              <li key={title} data-area={area} className="flex gap-3">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-area text-area-contrast"><Icon aria-hidden className="size-4.5" /></span>
                <span><span className="block text-sm font-semibold">{title}</span><span className="block text-xs leading-relaxed text-white/75">{text}</span></span>
              </li>
            ))}
          </ul>
        <p data-hero-stagger className="relative z-10 mt-6 border-t border-white/15 pt-4 text-xs text-white/75">Each person sees only what their role allows.</p>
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
            <span className="flex size-10 items-center justify-center rounded-xl bg-marigold text-ink">
              <GraduationCap className="size-5.5" />
            </span>
            <div>
              <p className="text-base font-bold tracking-tight text-foreground">PreSkool SMS</p>
              <p className="text-xs text-muted-foreground">School &amp; College ERP</p>
            </div>
          </div>

          {/* Form card */}
          <div
            ref={cardRef}
            className="erp-card relative overflow-hidden rounded-2xl shadow-xl"
          >
            <div className="p-6 sm:p-8">{children}</div>
          </div>

        </div>
      </section>
    </main>
  );
}
