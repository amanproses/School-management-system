"use client";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Mail, UserCheck, UserX } from "lucide-react";
import { useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import type { GridRow, RowAction } from "@/components/data-grid/types";
import { ConfirmDialog } from "@/components/feedback/confirm-dialog";
import { FormSkeleton, LoadingButton } from "@/components/feedback/loaders";
import { ErrorState, StatusBadge } from "@/components/feedback/states";
import { FormLimits, showFormError, SwitchField, TextField } from "@/components/forms/fields";
import { PageHeader } from "@/components/layout/page";
import { ResourcePage, type Resource } from "@/features/resources/resource-page";
import { amountOrZero, choice, emailText, optionalInt, optionalPhone, optionalText, phoneText, requiredInt, requiredText } from "@/features/resources/schemas";
import { api, messageOf } from "@/lib/api";
import { useSession } from "@/lib/session";

const billing = [{ value: "monthly", label: "Monthly" }, { value: "yearly", label: "Yearly" }];
const plans: Resource<GridRow> = {
  key: "plans", title: "Subscription plans", singular: "Plan", description: "What schools can subscribe to", endpoint: "/platform/plans", manage: "platform.plans.manage", defaultSort: "price:asc", canDelete: false, emptyHint: "Add a plan before approving schools.",
  columns: [{ key: "name", header: "Plan", type: "text", width: 180, pinned: "start", mark: "thing" }, { key: "price", header: "Price", type: "money", width: 140 }, { key: "billingCycle", header: "Billing", type: "enum", width: 110, options: billing }, { key: "maxStudents", header: "Student limit", type: "number", width: 130 }, { key: "maxStaff", header: "Staff limit", type: "number", width: 120 }, { key: "trialDays", header: "Trial days", type: "number", width: 110 }, { key: "isActive", header: "Status", type: "boolean", width: 110, render: (r) => <StatusBadge status={r.isActive ? "active" : "inactive"} /> }],
  fields: [{ name: "name", label: "Name", required: true }, { name: "code", label: "Code", required: true, createOnly: true, hint: "Lowercase letters, numbers and hyphens" }, { name: "description", label: "Description", kind: "multiline" }, { name: "price", label: "Price", required: true }, { name: "billingCycle", label: "Billing", kind: "select", required: true, options: billing }, { name: "maxStudents", label: "Student limit", kind: "number", hint: "Leave empty for no limit" }, { name: "maxStaff", label: "Staff limit", kind: "number", hint: "Leave empty for no limit" }, { name: "trialDays", label: "Trial days", kind: "number" }, { name: "isActive", label: "Active", kind: "switch", hint: "Only active plans can be given to new schools." }],
  schema: z.object({ name: requiredText("a name"), code: requiredText("a code", 40).regex(/^[a-z0-9-]+$/, "Use lowercase letters, numbers and hyphens"), description: optionalText(500), price: amountOrZero, billingCycle: choice("a billing cycle"), maxStudents: optionalInt(1, 1000000), maxStaff: optionalInt(1, 100000), trialDays: requiredInt(0, 365), isActive: z.boolean() }) as never,
  defaults: { billingCycle: "yearly", trialDays: 30, isActive: true },
};
export const PlansPage = () => <ResourcePage resource={plans} />;

const platformUsers: Resource<GridRow> = {
  key: "platform-users", title: "Platform users", singular: "User", description: "People who run the platform. They have full platform access.", endpoint: "/platform/users", manage: "platform.users.manage", defaultSort: "name:asc", canDelete: false, emptyHint: "",
  columns: [{ key: "name", header: "Name", type: "text", width: 220, pinned: "start", mark: "person" }, { key: "email", header: "Email", type: "text", width: 260 }, { key: "status", header: "Status", type: "enum", width: 120, options: ["active", "invited", "inactive"].map((v) => ({ value: v, label: v[0]!.toUpperCase() + v.slice(1) })), render: (r) => <StatusBadge status={String(r.status)} /> }, { key: "lastLoginAt", header: "Last sign-in", type: "datetime", width: 180 }],
  fields: [{ name: "name", label: "Full name", required: true }, { name: "email", label: "Email", kind: "email", required: true }, { name: "phone", label: "Phone", kind: "tel" }],
  schema: z.object({ name: requiredText("the full name", 150).min(2, "Enter the full name"), email: emailText, phone: optionalPhone }) as never, defaults: {},
};
export function PlatformUsersPage() {
  const client = useQueryClient();
  const { user: me } = useSession();
  const [target, setTarget] = useState<GridRow>();
  const actions = useMemo<RowAction<GridRow>[]>(() => [
    { label: "Resend invitation", icon: Mail, permission: "platform.users.manage", visible: (r) => r.status === "invited", onSelect: (r) => void api.post<{ invitationSent: boolean }>(`/platform/users/${r.id}/invitation`).then((x) => (x.invitationSent ? toast.success("Invitation sent") : toast.error("The email could not be sent. Try again later.")), (e: unknown) => toast.error(messageOf(e))) },
    { label: "Deactivate", icon: UserX, destructive: true, permission: "platform.users.manage", visible: (r) => r.status !== "inactive" && r.id !== me.id, onSelect: setTarget },
    { label: "Activate", icon: UserCheck, permission: "platform.users.manage", visible: (r) => r.status === "inactive", onSelect: setTarget },
  ], [me.id]);
  const off = target?.status !== "inactive";
  return (
    <ResourcePage resource={platformUsers} extraActions={actions}>
      {target && <ConfirmDialog open onOpenChange={(o) => !o && setTarget(undefined)} destructive={off} title={`${off ? "Deactivate" : "Activate"} ${String(target.name)}?`} description={off ? "They will be signed out everywhere." : "They will be able to sign in again."} confirmLabel={off ? "Deactivate" : "Activate"} onConfirm={async () => { await api.put(`/platform/users/${target.id}/status`, { status: off ? "inactive" : "active" }); await client.invalidateQueries({ queryKey: ["grid", "/platform/users"] }); }} />}
    </ResourcePage>
  );
}
const settingsSchema = z.object({ registrationsOpen: z.boolean(), supportEmail: z.union([z.literal(""), emailText]), supportPhone: z.union([z.literal(""), phoneText]) });
type Settings = z.infer<typeof settingsSchema>;
function SettingsForm({ values }: { values: Settings }) {
  const client = useQueryClient();
  const { control, handleSubmit, setError, reset, formState } = useForm<Settings>({ resolver: zodResolver(settingsSchema), defaultValues: values });
  const submit = handleSubmit(async (v) => { try { await api.put("/platform/settings", v); toast.success("Settings saved"); reset(v); await client.invalidateQueries({ queryKey: ["registration-info"] }); } catch (e) { showFormError(e, setError, ["supportEmail", "supportPhone"]); } });
  return <FormLimits schema={settingsSchema}><form onSubmit={(e) => void submit(e)} noValidate className="erp-card max-w-2xl rounded-xl"><div className="grid gap-5 p-5 sm:grid-cols-2 [&>:first-child]:col-span-full"><SwitchField control={control} name="registrationsOpen" label="Accept new schools" hint="When off, the registration page says registrations are closed." /><TextField control={control} name="supportEmail" label="Support email" type="email" /><TextField control={control} name="supportPhone" label="Support phone" type="tel" /></div><div className="flex justify-end rounded-b-xl border-t bg-muted/30 px-5 py-3"><LoadingButton type="submit" size="sm" loading={formState.isSubmitting} disabled={!formState.isDirty}>Save settings</LoadingButton></div></form></FormLimits>;
}
export function SettingsPage() {
  const { data, error, refetch } = useQuery({ queryKey: ["platform-settings"], queryFn: () => api.get<Settings>("/platform/settings"), staleTime: 0, gcTime: 0 });
  return <><PageHeader title="Settings" description="Platform-wide options" />{error ? <ErrorState error={error} onRetry={() => void refetch()} /> : data ? <SettingsForm values={data} /> : <FormSkeleton rows={3} />}</>;
}
