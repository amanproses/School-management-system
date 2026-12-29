import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

/** Where a record is on its way through fixed steps. `at` past the last step means everything is done. */
export function Stages({ steps, at, className }: { steps: readonly string[]; at: number; className?: string }) {
  return (
    <ol className={cn("flex px-4 py-4", className)}>{steps.map((label, i) => {
      const done = i < at;
      return (
        <li key={label} aria-current={i === at ? "step" : undefined} className="relative flex flex-1 flex-col items-center gap-2 px-1 text-center">
          {i > 0 && <span aria-hidden className="absolute top-3.5 right-1/2 h-0.5 w-full bg-border"><span className={cn("block h-full bg-area", i <= at ? "grow-x w-full" : "w-0")} /></span>}
          <span aria-hidden className={cn("relative flex size-7 items-center justify-center rounded-full text-xs font-semibold", done ? "bg-area text-area-contrast" : i === at ? "bg-card text-area ring-2 ring-area" : "bg-muted text-muted-foreground")}>{done ? <Check className="size-4" /> : i + 1}</span>
          <span className={cn("text-xs", i === at ? "font-semibold" : "text-muted-foreground")}>{label}</span>
        </li>
      );
    })}</ol>
  );
}
