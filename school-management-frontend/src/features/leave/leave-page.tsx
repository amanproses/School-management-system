"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Plus, Undo2, X } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { z } from "zod";
import { CommonDataGrid } from "@/components/data-grid/common-data-grid";
import type { GridConfig, GridRow } from "@/components/data-grid/types";
import { ConfirmDialog } from "@/components/feedback/confirm-dialog";
import { StatusBadge } from "@/components/feedback/states";
import { FormModal, formSchema } from "@/components/forms/record-form";
import { PageHeader } from "@/components/layout/page";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Ring, share } from "@/components/visual/figures";
import { asOptions } from "@/features/records/people-fields";
import { ResourcePage, type Resource } from "@/features/resources/resource-page";
import { choice, optionalInt, reasonText, requiredDate, requiredText } from "@/features/resources/schemas";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { useSession } from "@/lib/session";

const types: Resource<GridRow> = {
  key: "leave-types", title: "Leave types", singular: "Leave type", description: "Kinds of leave staff can ask for", endpoint: "/leave/types", manage: "leave.approve", defaultSort: "name:asc", emptyHint: "For example Casual leave, 12 days a year.",
  columns: [{ key: "name", header: "Name", type: "text", width: 200, pinned: "start", mark: "thing" }, { key: "daysPerYear", header: "Days a year", type: "number", width: 130 }, { key: "isPaid", header: "Paid", type: "boolean", width: 100 }, { key: "isActive", header: "Status", type: "boolean", width: 110, render: (r) => <StatusBadge status={r.isActive ? "active" : "inactive"} /> }],
  fields: [{ name: "name", label: "Name", required: true }, { name: "daysPerYear", label: "Days a year", kind: "number", hint: "Leave empty for no limit" }, { name: "isPaid", label: "Paid leave", kind: "switch" }, { name: "isActive", label: "Active", kind: "switch" }],
  schema: formSchema(z.object({ name: requiredText("a name", 60), daysPerYear: optionalInt(1, 366), isPaid: z.boolean(), isActive: z.boolean() })), defaults: { isPaid: true, isActive: true },
};
interface Balance { registered: boolean; employeeId: string | null; types: { id: string; name: string; daysPerYear: number | null; remaining: number | null }[] }
const applySchema = formSchema(z.object({ leaveTypeId: choice("a leave type"), startsOn: requiredDate, endsOn: requiredDate, reason: reasonText }).refine((v) => v.endsOn >= v.startsOn, { path: ["endsOn"], message: "Must not be before the first day" }));
const rejectSchema = formSchema(z.object({ note: requiredText("a reason", 500) }));

export function LeavePage() {
  const client = useQueryClient();
  const { can } = useSession();
  const [open, setOpen] = useState<{ kind: "apply" } | { kind: "approve" | "reject" | "cancel"; row: GridRow }>();
  const balance = useQuery({ queryKey: ["leave-balance"], queryFn: () => api.get<Balance>("/leave/balance"), enabled: can("leave.apply") });
  const me = balance.data?.employeeId;
  const refresh = () => Promise.all([["grid", "/leave"], ["leave-balance"], ["staff-day"]].map((queryKey) => client.invalidateQueries({ queryKey })));
  const close = () => setOpen(undefined);
  const config = useMemo<GridConfig<GridRow>>(() => {
    const pending = (r: GridRow) => r.status === "pending";
    return {
      module: "leave", title: "Leave requests", endpoint: "/leave", defaultSort: "startsOn:desc", empty: { title: "No leave requests" },
      columns: [{ key: "employeeName", header: "Name", type: "text", width: 200, pinned: "start", mark: "person" }, { key: "leaveTypeName", header: "Type", type: "text", width: 140 }, { key: "startsOn", header: "From", type: "date", width: 130 }, { key: "endsOn", header: "To", type: "date", width: 130 }, { key: "days", header: "Days", type: "number", width: 80 }, { key: "status", header: "Status", type: "enum", width: 120, options: asOptions(["pending", "approved", "rejected", "cancelled"]), render: (r) => <StatusBadge status={String(r.status)} /> }, { key: "reason", header: "Reason", type: "text", width: 240 }, { key: "reviewNote", header: "Review note", type: "text", width: 200, hidden: true }],
      rowActions: [{ label: "Approve", icon: Check, permission: "leave.approve", visible: (r) => pending(r) && r.employeeId !== me, onSelect: (row) => setOpen({ kind: "approve", row }) }, { label: "Reject", icon: X, permission: "leave.approve", destructive: true, visible: (r) => pending(r) && r.employeeId !== me, onSelect: (row) => setOpen({ kind: "reject", row }) }, { label: "Cancel request", icon: Undo2, permission: "leave.apply", visible: (r) => pending(r) && r.employeeId === me, onSelect: (row) => setOpen({ kind: "cancel", row }) }],
    };
  }, [me]);
  const describe = (r: GridRow) => `${String(r.employeeName)}, ${formatDate(r.startsOn as string)} to ${formatDate(r.endsOn as string)} (${String(r.days)} days)`;
  const list = <CommonDataGrid config={config} />;
  return (
    <>
      <PageHeader title="Leave" description={balance.data?.registered === false ? "Your account has no staff record yet, so you cannot apply for leave." : "Requests and approvals"} actions={balance.data?.registered && <Button size="sm" onClick={() => setOpen({ kind: "apply" })}><Plus /> Apply for leave</Button>} />
      {Boolean(balance.data?.types.length) && <ul className="stagger mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{balance.data!.types.map((t) => <li key={t.id} className="erp-card flex items-center gap-3.5 rounded-xl p-3.5 text-sm"><Ring size={48} stroke={5} value={t.remaining === null || !t.daysPerYear ? 100 : share(t.remaining, t.daysPerYear)} tone={t.remaining === 0 ? "bad" : "area"}><span aria-hidden className="text-sm font-semibold tabular-nums">{t.remaining ?? "∞"}</span></Ring><span className="min-w-0"><span className="block truncate font-semibold">{t.name}</span><span className="text-xs text-muted-foreground tabular-nums">{t.remaining === null ? "No limit" : `${t.remaining} of ${t.daysPerYear} days left`}</span></span></li>)}</ul>}
      {can("leave.approve") ? <Tabs defaultValue="requests"><TabsList><TabsTrigger value="requests">Requests</TabsTrigger><TabsTrigger value="types">Leave types</TabsTrigger></TabsList><TabsContent value="requests">{list}</TabsContent><TabsContent value="types"><ResourcePage resource={types} embedded /></TabsContent></Tabs> : list}
      {open?.kind === "apply" && <FormModal title="Apply for leave" description="Your request goes to an approver. Every day in the range counts, weekends included." groups={[{ fields: [{ name: "leaveTypeId", label: "Leave type", kind: "select", options: (balance.data?.types ?? []).map((t) => ({ value: t.id, label: t.name })), required: true }, { name: "startsOn", label: "First day", kind: "date", required: true }, { name: "endsOn", label: "Last day", kind: "date", required: true, min: (v) => v.startsOn as string }, { name: "reason", label: "Reason", kind: "multiline", required: true }] }]} schema={applySchema} submitLabel="Send request" onClose={close} onSubmit={async (v) => { await api.post("/leave", v); toast.success("Request sent"); await refresh(); }} />}
      {open?.kind === "approve" && <ConfirmDialog open onOpenChange={(o) => !o && close()} title="Approve this leave?" description={`${describe(open.row)}. These days are marked as leave in staff attendance.`} confirmLabel="Approve" onConfirm={async () => { await api.post(`/leave/${open.row.id}/review`, { status: "approved" }); toast.success("Leave approved"); await refresh(); }} />}
      {open?.kind === "reject" && <FormModal destructive title="Reject leave" description={describe(open.row)} groups={[{ fields: [{ name: "note", label: "Reason", kind: "multiline", required: true }] }]} schema={rejectSchema} submitLabel="Reject request" onClose={close} onSubmit={async (v) => { await api.post(`/leave/${open.row.id}/review`, { ...v, status: "rejected" }); toast.success("Request rejected"); await refresh(); }} />}
      {open?.kind === "cancel" && <ConfirmDialog open onOpenChange={(o) => !o && close()} destructive title="Cancel this request?" description={describe(open.row)} confirmLabel="Cancel request" onConfirm={async () => { await api.post(`/leave/${open.row.id}/cancel`); await refresh(); }} />}
    </>
  );
}
