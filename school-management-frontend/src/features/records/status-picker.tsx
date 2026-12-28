"use client";
import { useId } from "react";
import { humanize } from "@/lib/format";
import { cn } from "@/lib/utils";

const tone: Record<string, string> = { present: "has-checked:bg-success has-checked:text-white", absent: "has-checked:bg-destructive has-checked:text-white", late: "has-checked:bg-warning has-checked:text-white", half_day: "has-checked:bg-warning has-checked:text-white", leave: "has-checked:bg-info has-checked:text-white" };
/** One choice from a short row of statuses. Native radio buttons keep arrow keys and screen readers working. */
export function StatusPicker({ label, options, value, onChange, disabled }: { label: string; options: readonly string[]; value: string | null; onChange: (value: string) => void; disabled?: boolean }) {
  const name = useId();
  return (
    <div role="radiogroup" aria-label={label} className="flex overflow-hidden rounded-md border">
      {options.map((o) => (
        <label key={o} className={cn("cursor-pointer border-r px-2 py-1 text-xs font-medium whitespace-nowrap text-secondary-foreground last:border-0 hover:bg-muted has-focus-visible:ring-2 has-focus-visible:ring-ring has-focus-visible:ring-inset has-disabled:cursor-default", tone[o])}>
          <input type="radio" className="sr-only" name={name} value={o} checked={value === o} disabled={disabled} onChange={() => onChange(o)} />{humanize(o)}
        </label>
      ))}
    </div>
  );
}
