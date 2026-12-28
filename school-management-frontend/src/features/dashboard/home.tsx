"use client";
import Link from "next/link";
import { PageHeader } from "@/components/layout/page";
import { platformNavigation, schoolNavigation, visibleNavigation } from "@/components/layout/navigation";
import { useSession } from "@/lib/session";

/** Role dashboards replace this as their modules start to hold data. Until then it links only to screens that work. */
export function Home() {
  const { user, school, can } = useSession();
  const items = visibleNavigation(user.userType === "platform" ? platformNavigation : schoolNavigation, can).flatMap((g) => g.items).filter((i) => i.href !== "/app");
  return (
    <>
      <PageHeader title={`Welcome, ${user.name}`} description={school?.name ?? "Platform administration"} />
      {school && !school.onboarded && can("school.update") && <Link href="/app/setup" className="mb-4 flex items-center justify-between gap-4 rounded-lg border border-info/25 bg-info/5 px-4 py-3 text-sm outline-none hover:border-info focus-visible:ring-2 focus-visible:ring-ring"><span><span className="block font-medium">Finish setting up your school</span><span className="text-secondary-foreground">Add your session, classes and subjects to start using it.</span></span><span className="shrink-0 font-medium text-primary">Continue setup</span></Link>}
      <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {[...items.map((i) => ({ href: i.href, label: i.label })), { href: "/app/account", label: "Account and security" }].map((i) => (
          <li key={i.href}><Link href={i.href} className="block rounded-lg border bg-card px-4 py-3 text-sm font-medium outline-none hover:border-ring focus-visible:ring-2 focus-visible:ring-ring">{i.label}</Link></li>
        ))}
      </ul>
    </>
  );
}
