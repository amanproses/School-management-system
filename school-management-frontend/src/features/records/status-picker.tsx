"use client";
import { useId } from "react";
import { humanize } from "@/lib/format";
import { cn } from "@/lib/utils";

const tone: Record<string, string> = { present: "has-checked:bg-success has-checked:text-white dark:has-checked:text-[#18181b]", absent: "has-checked:bg-destructive has-checked:text-white dark:has-checked:text-[#18181b]", late: "has-checked:bg-warning has-checked:text-white dark:has-checked:text-[#18181b]", half_day: "has-checked:bg-warning has-checked:text-white dark:has-checked:text-[#18181b]", leave: "has-checked:bg-info has-checked:text-white dark:has-checked:text-[#18181b]" };
/** One choice from a short row of statuses. Native radio buttons keep arrow keys and screen readers working. */
export function StatusPicker({ label, options, value, onChange, disabled }: { label: string; options: readonly string[]; value: string | null; onChange: (value: string) => void; disabled?: boolean }) {
  const name = useId();
  return (
    <div role="radiogroup" aria-label={label} className="flex gap-0.5 rounded-lg bg-muted p-0.5">
      {options.map((o) => (
        <label key={o} className={cn("cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap text-secondary-foreground transition-all duration-150 hover:bg-card has-checked:shadow-sm has-focus-visible:ring-2 has-focus-visible:ring-ring has-disabled:cursor-default", tone[o])}>
          <input type="radio" className="sr-only" name={name} value={o} checked={value === o} disabled={disabled} onChange={() => onChange(o)} />{humanize(o)}
        </label>
      ))}
    </div>
  );
}
