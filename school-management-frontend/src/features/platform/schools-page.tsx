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
import { Modal, ModalBody, ModalClose, ModalFooter, useModalForm } from "@/components/ui/modal";
import { useOptions } from "@/components/forms/record-form";
import { choice, requiredDate } from "@/features/resources/schemas";
import { Facts } from "@/features/records/panels";
import { api } from "@/lib/api";
import { formatDate, formatDateTime } from "@/lib/format";
import { useSession } from "@/lib/session";

interface SchoolDetail { id: string; name: string; code: string; email: string; phone: string; city: string | null; state: string | null; status: "active" | "suspended"; onboardingCompletedAt: string | null; createdAt: string; staff: number; testPasswords: boolean; subscription: { planId: string; status: string; startsOn: string; endsOn: string; plan: { name: string } } | null }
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
  useModalForm({ dirty: formState.isDirty, busy: formState.isSubmitting });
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
  useModalForm({ dirty: formState.isDirty, busy: formState.isSubmitting });
  return (
    <FormLimits schema={statusSchema}><form className="space-y-3 border-t p-4" noValidate onSubmit={(e) => void handleSubmit((v) => save("status", { status: suspending ? "suspended" : "active", reason: v.reason || undefined }, suspending ? "School suspended" : "School activated", setError, ["reason"]))(e)}>
      <h3 className="text-sm font-semibold">{suspending ? "Suspend school" : "Activate school"}</h3>
      <p className="text-sm text-muted-foreground">{suspending ? "Everyone at this school loses access immediately. No data is deleted." : "Everyone at this school can sign in again."}</p>
      <TextField control={control} name="reason" label="Reason" required={suspending} hint="Kept in the audit log" />
      <LoadingButton type="submit" size="sm" variant={suspending ? "destructive" : "default"} loading={formState.isSubmitting}>{suspending ? "Suspend school" : "Activate school"}</LoadingButton>
    </form></FormLimits>
  );
}
/** For testing without email. The API refuses this unless TEST_PASSWORDS_ENABLED is set. */
function TestLogin({ schoolId }: { schoolId: string }) {
  const [login, setLogin] = useState<{ name: string; email: string; password: string }>();
  const [busy, setBusy] = useState(false);
  const create = async () => {
    setBusy(true);
    try { setLogin(await api.post<{ name: string; email: string; password: string }>(`/platform/schools/${schoolId}/test-password`)); }
    catch (e) { toast.error(e instanceof Error ? e.message : "Could not create a password"); }
    finally { setBusy(false); }
  };
  return (
    <section className="space-y-3 border-t p-4">
      <h3 className="text-sm font-semibold">Test login</h3>
      <p className="text-sm text-muted-foreground">Creates a new password for this school&apos;s administrator. Their current password stops working and they are signed out.</p>
      {login && <div className="select-text rounded-md border" aria-live="polite"><Facts items={[["Email", login.email], ["Password", <code key="p" className="break-all">{login.password}</code>]]} /></div>}
      {login && <p className="text-sm text-muted-foreground">Copy it now. It is not shown again after you close this window.</p>}
      <LoadingButton type="button" size="sm" variant="outline" loading={busy} onClick={() => void create()}>{login ? "Create another password" : "Create test password"}</LoadingButton>
    </section>
  );
}
function SchoolModal({ id, onClose }: { id: string; onClose: () => void }) {
  const { can } = useSession();
  const { data: school, error, refetch, dataUpdatedAt } = useQuery({ queryKey: ["platform-school", id], queryFn: () => api.get<SchoolDetail>(`/platform/schools/${id}`), staleTime: 0 });
  return (
    <Modal title={school?.name ?? "School"} description={school?.code ?? "Loading details"} onClose={onClose}>
      {error ? <ErrorState error={error} onRetry={() => void refetch()} /> : !school ? <ModalBody><FormSkeleton rows={6} /></ModalBody> : (
        <ModalBody className="px-2 py-1">
          <div className="border-b pb-1"><Facts items={[["Status", <StatusBadge key="s" status={school.status} />], ["Location", [school.city, school.state].filter(Boolean).join(", ") || "–"], ["Email", school.email], ["Phone", school.phone], ["Staff accounts", String(school.staff)], ["Joined", formatDateTime(school.createdAt)], ["Setup", school.onboardingCompletedAt ? `Finished ${formatDateTime(school.onboardingCompletedAt)}` : "Not finished"]]} /></div>
          {can("platform.plans.manage") && <SubscriptionForm key={`p${dataUpdatedAt}`} school={school} />}
          {school.testPasswords && can("platform.schools.manage") && <TestLogin schoolId={school.id} />}
          {can("platform.schools.manage") && <StatusForm key={`s${dataUpdatedAt}`} school={school} />}
        </ModalBody>
      )}
      <ModalFooter><ModalClose /></ModalFooter>
    </Modal>
  );
}
export function SchoolsPage() {
  const [open, setOpen] = useState<string>();
  const [config] = useState<GridConfig<GridRow>>(() => ({
    module: "schools", title: "Schools", endpoint: "/platform/schools", defaultSort: "name:asc", onRowOpen: (r) => setOpen(r.id),
    columns: [
      { key: "name", header: "School", type: "text", width: 240, pinned: "start", mark: "thing" }, { key: "code", header: "Code", type: "text", width: 130 }, { key: "status", header: "Status", type: "enum", width: 120, options: [{ value: "active", label: "Active" }, { value: "suspended", label: "Suspended" }], render: (r) => <StatusBadge status={String(r.status)} /> },
      { key: "city", header: "City", type: "text", width: 130 }, { key: "plan", header: "Plan", type: "text", width: 120, queryable: false }, { key: "subscriptionStatus", header: "Subscription", type: "text", width: 130, queryable: false, render: (r) => (r.subscriptionStatus ? <StatusBadge status={String(r.subscriptionStatus)} /> : "–") }, { key: "subscriptionEndsOn", header: "Ends", type: "date", width: 130, queryable: false, render: (r) => formatDate(r.subscriptionEndsOn as string | null) || "–" },
      { key: "createdAt", header: "Joined", type: "datetime", width: 180 }, { key: "email", header: "Email", type: "text", width: 220, hidden: true },
    ],
  }));
  return <><PageHeader title="Schools" description="Every school on the platform" /><CommonDataGrid config={config} />{open && <SchoolModal id={open} onClose={() => setOpen(undefined)} />}</>;
}
