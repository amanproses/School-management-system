"use client";
import { CalendarClock, Lock } from "lucide-react";
import { formatDate } from "@/lib/format";
import { useSession } from "@/lib/session";
import { cn } from "@/lib/utils";

const WARN_DAYS = 14;
/** Staff learn in time that the plan is ending. The API refuses changes once it has, so everyone is told why. */
export function SubscriptionBanner() {
  const { school, user, can } = useSession();
  const s = school?.subscription;
  if (!s || user.userType === "platform") return null;
  if (!s.ended && (s.daysLeft > WARN_DAYS || !can("school.update"))) return null;
  const Icon = s.ended ? Lock : CalendarClock;
  return (
    <p role="status" className={cn("flex items-center gap-2 border-b px-4 py-2 text-sm md:px-6", s.ended ? "border-destructive/25 bg-destructive/8 text-destructive" : "border-warning/25 bg-warning/8 text-foreground")}>
      <Icon aria-hidden className="size-4 shrink-0" />
      {s.ended ? `The school’s ${s.plan} plan ended on ${formatDate(s.endsOn)}. You can still look at everything, but nothing can be changed until it is renewed.` : `The ${s.plan} plan ends ${s.daysLeft === 0 ? "today" : s.daysLeft === 1 ? "tomorrow" : `in ${s.daysLeft} days`}, on ${formatDate(s.endsOn)}. Contact us to renew it.`}
    </p>
  );
}
