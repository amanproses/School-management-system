import { GraduationCap } from "lucide-react";
import type { Metadata } from "next";
import { RegisterForm } from "@/features/registration/register-form";

export const metadata: Metadata = { title: "Register your school" };
export default function Page() {
  return (
    <main className="mx-auto w-full max-w-2xl p-4 sm:py-10">
      <div className="mb-6 flex items-center gap-2.5"><span className="flex size-8 items-center justify-center rounded-md bg-primary text-primary-foreground"><GraduationCap className="size-4.5" /></span><span className="text-sm font-semibold">School Management</span></div>
      <div className="rounded-lg border bg-card p-5"><RegisterForm /></div>
    </main>
  );
}
