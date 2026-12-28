import { GraduationCap } from "lucide-react";
import type { ReactNode } from "react";

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <main className="flex min-h-dvh items-center justify-center p-4">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex items-center gap-2.5">
          <span className="flex size-8 items-center justify-center rounded-md bg-primary text-primary-foreground"><GraduationCap className="size-4.5" /></span>
          <span className="text-sm font-semibold">School Management</span>
        </div>
        <div className="rounded-lg border bg-card p-5">{children}</div>
      </div>
    </main>
  );
}
