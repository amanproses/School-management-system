"use client";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useForm, useWatch, type FieldPath, type FieldValues, type UseFormSetError } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import { CommonDataGrid } from "@/components/data-grid/common-data-grid";
import type { GridConfig, GridRow } from "@/components/data-grid/types";
import { FormSkeleton, LoadingButton } from "@/components/feedback/loaders";
import { ErrorState, StatusBadge } from "@/components/feedback/states";
import { FormLimits, SelectField, showFormError, TextField } from "@/components/forms/fields";
import { PageHeader } from "@/components/layout/page";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useOptions } from "@/components/forms/record-form";
import { choice, requiredDate } from "@/features/resources/schemas";
import { api } from "@/lib/api";
import { formatDate, formatDateTime } from "@/lib/format";
import { useSession } from "@/lib/session";

interface SchoolDetail { id: string; name: string; code: string; email: string; phone: string; city: string | null; state: string | null; status: "active" | "suspended"; onboardingCompletedAt: string | null; createdAt: string; staff: number; subscription: { planId: string; status: string; startsOn: string; endsOn: string; plan: { name: string } } | null }
const subscriptionSchema = z.object({ planId: choice("a plan"), status: choice("a status"), startsOn: requiredDate, endsOn: requiredDate }).refine((v) => v.endsOn >= v.startsOn, { path: ["endsOn"], message: "Must not be before the start date" });
const statusSchema = z.object({ reason: z.string().trim().max(500) });
const statuses = ["trial", "active", "expired", "cancelled"].map((value) => ({ value, label: value[0]!.toUpperCase() + value.slice(1) }));

function useSave(id: string) {
  const client = useQueryClient();
  return async <T extends FieldValues>(path: string, body: unknown, message: string, setError: UseFormSetError<T>, fields: FieldPath<T>[]) => {
    try {
      await api.put(`/platform/schools/${id}/${path}`, body);
      toast.success(message);
      await Promise.all([["platform-school", id], ["grid", "/platform/schools"], ["platform-dashboard"]].map((queryKey) => client.invalidateQueries({ queryKey })));
    } catch (e) { showFormError(e, setError, fields); }
  };
}
function SubscriptionForm({ school }: { school: SchoolDetail }) {
  const save = useSave(school.id);
  const plans = useOptions({ endpoint: "/platform/plans" });
  const s = school.subscription;
  const { control, handleSubmit, setError, formState } = useForm<z.infer<typeof subscriptionSchema>>({ mode: "onTouched", resolver: zodResolver(subscriptionSchema), defaultValues: { planId: s?.planId ?? "", status: s?.status ?? "active", startsOn: s?.startsOn ?? "", endsOn: s?.endsOn ?? "" } });
  const startsOn = useWatch({ control, name: "startsOn" });
  return (
    <FormLimits schema={subscriptionSchema}><form className="space-y-4 p-4" noValidate onSubmit={(e) => void handleSubmit((v) => save("subscription", v, "Subscription saved", setError, ["planId", "status", "startsOn", "endsOn"]))(e)}>
      <h3 className="text-sm font-semibold">Subscription</h3>
      <div className="grid gap-4 sm:grid-cols-2"><SelectField control={control} name="planId" label="Plan" required options={plans.data ?? []} /><SelectField control={control} name="status" label="Status" required options={statuses} /><TextField control={control} name="startsOn" label="Starts on" required /><TextField control={control} name="endsOn" label="Ends on" required limits={startsOn ? { min: startsOn } : undefined} /></div>
      <LoadingButton type="submit" size="sm" loading={formState.isSubmitting}>Save subscription</LoadingButton>
    </form></FormLimits>
  );
}
function StatusForm({ school }: { school: SchoolDetail }) {
  const save = useSave(school.id);
  const suspending = school.status === "active";
  const { control, handleSubmit, setError, formState } = useForm<z.infer<typeof statusSchema>>({ resolver: zodResolver(suspending ? statusSchema.refine((v) => v.reason.length >= 5, { path: ["reason"], message: "Give a reason for suspending the school" }) : statusSchema), defaultValues: { reason: "" } });
  return (
    <FormLimits schema={statusSchema}><form className="space-y-3 border-t p-4" noValidate onSubmit={(e) => void handleSubmit((v) => save("status", { status: suspending ? "suspended" : "active", reason: v.reason || undefined }, suspending ? "School suspended" : "School activated", setError, ["reason"]))(e)}>
      <h3 className="text-sm font-semibold">{suspending ? "Suspend school" : "Activate school"}</h3>
      <p className="text-sm text-muted-foreground">{suspending ? "Everyone at this school loses access immediately. No data is deleted." : "Everyone at this school can sign in again."}</p>
      <TextField control={control} name="reason" label="Reason" required={suspending} hint="Kept in the audit log" />
      <LoadingButton type="submit" size="sm" variant={suspending ? "destructive" : "default"} loading={formState.isSubmitting}>{suspending ? "Suspend school" : "Activate school"}</LoadingButton>
    </form></FormLimits>
  );
}
function SchoolSheet({ id, onClose }: { id: string; onClose: () => void }) {
  const { can } = useSession();
  const { data: school, error, refetch, dataUpdatedAt } = useQuery({ queryKey: ["platform-school", id], queryFn: () => api.get<SchoolDetail>(`/platform/schools/${id}`), staleTime: 0 });
  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="gap-0 data-[side=right]:w-full data-[side=right]:sm:max-w-md">
        <SheetHeader className="border-b"><SheetTitle>{school?.name ?? "School"}</SheetTitle><SheetDescription>{school?.code ?? "Loading details"}</SheetDescription></SheetHeader>
        {error ? <ErrorState error={error} onRetry={() => void refetch()} /> : !school ? <div className="p-4"><FormSkeleton rows={6} /></div> : (
          <div className="overflow-y-auto">
            <dl className="divide-y border-b px-4 text-sm">{([["Status", <StatusBadge key="s" status={school.status} />], ["Location", [school.city, school.state].filter(Boolean).join(", ") || "–"], ["Email", school.email], ["Phone", school.phone], ["Staff accounts", school.staff], ["Joined", formatDateTime(school.createdAt)], ["Setup", school.onboardingCompletedAt ? `Finished ${formatDateTime(school.onboardingCompletedAt)}` : "Not finished"]] as const).map(([k, v]) => <div key={k} className="flex justify-between gap-4 py-2"><dt className="text-muted-foreground">{k}</dt><dd className="min-w-0 text-right break-words">{v}</dd></div>)}</dl>
            {can("platform.plans.manage") && <SubscriptionForm key={`p${dataUpdatedAt}`} school={school} />}
            {can("platform.schools.manage") && <StatusForm key={`s${dataUpdatedAt}`} school={school} />}
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
export function SchoolsPage() {
  const [open, setOpen] = useState<string>();
  const [config] = useState<GridConfig<GridRow>>(() => ({
    module: "schools", title: "Schools", endpoint: "/platform/schools", defaultSort: "name:asc", onRowOpen: (r) => setOpen(r.id),
    columns: [
      { key: "name", header: "School", type: "text", width: 240, pinned: "start" }, { key: "code", header: "Code", type: "text", width: 130 }, { key: "status", header: "Status", type: "enum", width: 120, options: [{ value: "active", label: "Active" }, { value: "suspended", label: "Suspended" }], render: (r) => <StatusBadge status={String(r.status)} /> },
      { key: "city", header: "City", type: "text", width: 130 }, { key: "plan", header: "Plan", type: "text", width: 120, queryable: false }, { key: "subscriptionStatus", header: "Subscription", type: "text", width: 130, queryable: false, render: (r) => (r.subscriptionStatus ? <StatusBadge status={String(r.subscriptionStatus)} /> : "–") }, { key: "subscriptionEndsOn", header: "Ends", type: "date", width: 130, queryable: false, render: (r) => formatDate(r.subscriptionEndsOn as string | null) || "–" },
      { key: "createdAt", header: "Joined", type: "datetime", width: 180 }, { key: "email", header: "Email", type: "text", width: 220, hidden: true },
    ],
  }));
  return <><PageHeader title="Schools" description="Every school on the platform" /><CommonDataGrid config={config} />{open && <SchoolSheet id={open} onClose={() => setOpen(undefined)} />}</>;
}
