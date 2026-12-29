import { MapPinOff } from "lucide-react";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";

export default function NotFound() {
  return (
    <main className="squared flex min-h-dvh items-center justify-center p-6">
      <div className="erp-card flex max-w-sm flex-col items-center gap-2 rounded-2xl p-8 text-center">
        <span aria-hidden className="mb-2 flex size-14 items-center justify-center rounded-full bg-primary/10 text-primary"><MapPinOff className="size-7" /></span>
        <h1 className="font-heading text-xl font-semibold">Page not found</h1>
        <p className="text-sm text-muted-foreground">The address may be wrong, or the page may have moved.</p>
        <Link href="/app" className={buttonVariants({ className: "mt-3" })}>Go to the dashboard</Link>
      </div>
    </main>
  );
}
