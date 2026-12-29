"use client";
import { Lock } from "lucide-react";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { EmptyState } from "@/components/feedback/states";
import { useSession } from "@/lib/session";
import { placeOf } from "./navigation";

/**
 * The label on the cover of the notebook: every page opens with the colour and icon of its part of the school.
 * `media` replaces the icon, for example with a photo. `badge` stands beside the title.
 */
export function PageHeader({ title, description, actions, badge, media, children }: { title: string; description?: ReactNode; actions?: ReactNode; badge?: ReactNode; media?: ReactNode; /** A second row, such as a few key facts */ children?: ReactNode }) {
  const { icon: Icon } = placeOf(usePathname());
  return (
    <header className="erp-card relative mb-4 overflow-hidden rounded-xl">
      <span aria-hidden className="ruled pointer-events-none absolute inset-y-0 right-0 w-1/2" />
      <span aria-hidden className="absolute inset-y-0 left-0 w-1.5 bg-area" />
      <div className="relative flex flex-wrap items-center gap-x-4 gap-y-3 py-3.5 pr-4 pl-5.5">
        {media ?? <span aria-hidden className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-area text-area-contrast shadow-sm"><Icon className="size-5.5" /></span>}
        <div className="min-w-0 flex-1 basis-52">
          <h1 className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xl font-semibold text-foreground">{title}{badge}</h1>
          {description && <p className="mt-0.5 text-sm text-muted-foreground">{description}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {children && <div className="relative border-t bg-card/80 pr-4 pl-5.5">{children}</div>}
    </header>
  );
}
/** Short facts under a page title, side by side. Empty ones are left out. */
export function HeaderFacts({ items }: { items: [string, ReactNode][] }) {
  const shown = items.filter(([, v]) => v !== null && v !== undefined && v !== "" && v !== false);
  return <dl className="flex flex-wrap gap-x-8 gap-y-2 py-2.5 text-sm">{shown.map(([k, v]) => <div key={k}><dt className="text-xs text-muted-foreground">{k}</dt><dd className="font-medium">{v}</dd></div>)}</dl>;
}
/** Explains a missing permission. The API enforces it either way. */
export function RequirePermission({ permission, children }: { permission: string | readonly string[]; children: ReactNode }) {
  const { can } = useSession();
  return can(permission) ? children : <EmptyState icon={Lock} title="You do not have access to this page" description="Ask your administrator if you need it for your work." />;
}
