"use client";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import { CommonDataGrid } from "@/components/data-grid/common-data-grid";
import type { GridConfig, GridRow } from "@/components/data-grid/types";
import { FormSkeleton, LoadingButton } from "@/components/feedback/loaders";
import { ErrorState, StatusBadge } from "@/components/feedback/states";
import { FormLimits, SelectField, showFormError, TextField } from "@/components/forms/fields";
import { PageHeader } from "@/components/layout/page";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useOptions } from "@/components/forms/record-form";
import { choice, codeText } from "@/features/resources/schemas";
import { api } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { useSession } from "@/lib/session";

interface Application { id: string; schoolName: string; schoolEmail: string; schoolPhone: string; addressLine: string | null; city: string | null; state: string | null; postalCode: string | null; board: string | null; expectedStudents: number | null; adminName: string; adminEmail: string; adminPhone: string; status: string; reviewNote: string | null; createdAt: string; adminEmailInUse: boolean }
const approveSchema = z.object({ code: codeText.min(3, "Use at least 3 characters"), planId: choice("a plan") });
const rejectSchema = z.object({ reason: z.string().trim().min(5, "Explain why, so the school can act on it").max(500) });
const suggestCode = (name: string) => name.toUpperCase().replace(/[^A-Z0-9 ]/g, "").split(" ").filter(Boolean).slice(0, 2).join("-").slice(0, 20);

const useDone = (onClose: () => void) => { const client = useQueryClient(); return async () => { await Promise.all([client.invalidateQueries({ queryKey: ["grid"] }), client.invalidateQueries({ queryKey: ["platform-dashboard"] })]); onClose(); }; };
function ApproveForm({ app, onClose, onReject }: { app: Application; onClose: () => void; onReject: () => void }) {
  const done = useDone(onClose);
  const plans = useOptions({ endpoint: "/platform/plans" });
  const { control, handleSubmit, setError, formState } = useForm<z.infer<typeof approveSchema>>({ resolver: zodResolver(approveSchema), defaultValues: { code: suggestCode(app.schoolName), planId: "" } });
  const submit = handleSubmit(async (v) => {
    try {
      const res = await api.post<{ invitationSent: boolean }>(`/platform/registrations/${app.id}/approve`, v);
      if (res.invitationSent) toast.success(`${app.schoolName} approved. The administrator was invited.`); else toast.warning("School approved, but the invitation email could not be sent.");
      await done();
    } catch (e) { showFormError(e, setError, ["code", "planId"]); }
  });
  return (
    <FormLimits schema={approveSchema}><form onSubmit={(e) => void submit(e)} noValidate>
      <div className="space-y-4 p-4">
        {app.adminEmailInUse && <p role="alert" className="rounded-md border border-warning/25 bg-warning/8 px-3 py-2 text-sm text-warning">{app.adminEmail} already has an account, so approval will fail. Ask the school to apply with another administrator email.</p>}
        <TextField control={control} name="code" label="School code" required hint="Short and unique. It cannot be changed later." /><SelectField control={control} name="planId" label="Plan" required options={plans.data ?? []} />
      </div>
      <SheetFooter className="flex-row justify-end border-t"><Button type="button" variant="outline" onClick={onReject}>Reject instead</Button><LoadingButton type="submit" loading={formState.isSubmitting} disabled={app.adminEmailInUse}>Approve school</LoadingButton></SheetFooter>
    </form></FormLimits>
  );
}
function RejectForm({ app, onClose, onBack }: { app: Application; onClose: () => void; onBack: () => void }) {
  const done = useDone(onClose);
  const { control, handleSubmit, setError, formState } = useForm<z.infer<typeof rejectSchema>>({ resolver: zodResolver(rejectSchema), defaultValues: { reason: "" } });
  const submit = handleSubmit(async (v) => {
    try { await api.post(`/platform/registrations/${app.id}/reject`, v); toast.success("Application rejected"); await done(); } catch (e) { showFormError(e, setError, ["reason"]); }
  });
  return (
    <FormLimits schema={rejectSchema}><form onSubmit={(e) => void submit(e)} noValidate>
      <div className="p-4"><TextField control={control} name="reason" label="Reason" required multiline hint="This text is emailed to the applicant." /></div>
      <SheetFooter className="flex-row justify-end border-t"><Button type="button" variant="outline" onClick={onBack}>Back</Button><LoadingButton type="submit" variant="destructive" loading={formState.isSubmitting}>Reject application</LoadingButton></SheetFooter>
    </form></FormLimits>
  );
}
function ApplicationSheet({ id, onClose }: { id: string; onClose: () => void }) {
  const { can } = useSession();
  const [rejecting, setRejecting] = useState(false);
  const { data: app, error, refetch } = useQuery({ queryKey: ["application", id], queryFn: () => api.get<Application>(`/platform/registrations/${id}`), staleTime: 0 });
  const rows = app && ([["School email", app.schoolEmail], ["School phone", app.schoolPhone], ["Address", [app.addressLine, app.city, app.state, app.postalCode].filter(Boolean).join(", ")], ["Board", app.board], ["Students", app.expectedStudents], ["Administrator", app.adminName], ["Administrator email", app.adminEmail], ["Administrator phone", app.adminPhone], ["Received", formatDateTime(app.createdAt)], ["Rejection reason", app.reviewNote]] as const).filter(([, v]) => v);
  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="gap-0 data-[side=right]:w-full data-[side=right]:sm:max-w-md">
        <SheetHeader className="border-b"><SheetTitle>{app?.schoolName ?? "Application"}</SheetTitle><SheetDescription>School application</SheetDescription></SheetHeader>
        {error ? <ErrorState error={error} onRetry={() => void refetch()} /> : !app || !rows ? <div className="p-4"><FormSkeleton rows={6} /></div> : (
          <div className="overflow-y-auto">
            <dl className="divide-y border-b px-4 text-sm"><div className="flex justify-between py-2"><dt className="text-muted-foreground">Status</dt><dd><StatusBadge status={app.status} /></dd></div>{rows.map(([k, v]) => <div key={k} className="flex justify-between gap-4 py-2"><dt className="shrink-0 text-muted-foreground">{k}</dt><dd className="min-w-0 text-right break-words">{v}</dd></div>)}</dl>
            {app.status === "pending" && can("platform.registrations.review") && (rejecting ? <RejectForm app={app} onClose={onClose} onBack={() => setRejecting(false)} /> : <ApproveForm app={app} onClose={onClose} onReject={() => setRejecting(true)} />)}
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
export function ApplicationsPage() {
  const [open, setOpen] = useState<string>();
  const [config] = useState<GridConfig<GridRow>>(() => ({
    module: "registrations", title: "School applications", endpoint: "/platform/registrations", defaultSort: "createdAt:desc", onRowOpen: (r) => setOpen(r.id), empty: { title: "No applications yet", description: "Schools apply from the public registration page." },
    columns: [
      { key: "schoolName", header: "School", type: "text", width: 240, pinned: "start" }, { key: "status", header: "Status", type: "enum", width: 120, options: ["pending", "approved", "rejected"].map((v) => ({ value: v, label: v[0]!.toUpperCase() + v.slice(1) })), render: (r) => <StatusBadge status={String(r.status)} /> },
      { key: "city", header: "City", type: "text", width: 130 }, { key: "expectedStudents", header: "Students", type: "number", width: 110 }, { key: "adminName", header: "Administrator", type: "text", width: 180 }, { key: "adminEmail", header: "Administrator email", type: "text", width: 230 }, { key: "createdAt", header: "Received", type: "datetime", width: 180 }, { key: "reviewedAt", header: "Reviewed", type: "datetime", width: 180, hidden: true },
    ],
  }));
  return <><PageHeader title="School applications" description="Review schools that want to join" /><CommonDataGrid config={config} />{open && <ApplicationSheet id={open} onClose={() => setOpen(undefined)} />}</>;
}
