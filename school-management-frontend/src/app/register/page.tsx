import { GraduationCap } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { RegisterForm } from "@/features/registration/register-form";

export const metadata: Metadata = { title: "Register your school" };
export default function Page() {
  return (
    <main className="relative min-h-dvh px-4 py-6 sm:py-10">
      <div aria-hidden className="bg-ink absolute inset-x-0 top-0 h-72 overflow-hidden"><div className="squared absolute inset-0" /></div>
      <div className="relative mx-auto w-full max-w-3xl">
        <div className="mb-6 flex items-center justify-between gap-3">
          <Link href="/login" className="flex items-center gap-3 outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-lg">
            <span className="flex size-10 items-center justify-center rounded-xl bg-marigold text-ink">
              <GraduationCap className="size-5.5" />
            </span>
            <div>
              <span className="block text-sm font-bold tracking-tight text-white">PreSkool SMS</span>
              <span className="block text-xs text-white/80">School Registration</span>
            </div>
          </Link>
          <ThemeToggle variant="outline" className="bg-card/80 backdrop-blur-md" />
        </div>
        <div className="erp-card overflow-hidden rounded-2xl shadow-xl">
          <div className="p-5 sm:p-7">
            <RegisterForm />
          </div>
        </div>
      </div>
    </main>
  );
}
