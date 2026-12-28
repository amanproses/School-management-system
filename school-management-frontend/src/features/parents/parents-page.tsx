"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { KeyRound, Pencil, Plus, Trash2, UserPlus } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { z } from "zod";
import { CommonDataGrid } from "@/components/data-grid/common-data-grid";
import type { GridConfig, GridRow } from "@/components/data-grid/types";
import { ConfirmDialog } from "@/components/feedback/confirm-dialog";
import { FormSkeleton } from "@/components/feedback/loaders";
import { ErrorState, StatusBadge } from "@/components/feedback/states";
import { FormSheet, formSchema, type FieldGroup, type Values } from "@/components/forms/record-form";
import { PageHeader } from "@/components/layout/page";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Facts, PortalAccountSheet, type Account } from "@/features/records/panels";
import { addressFields, addressOf, addressShape, asOptions, relations, studentLookup } from "@/features/records/people-fields";
import { choice, optionalEmail, optionalText, phoneText, requiredText } from "@/features/resources/schemas";
import { api } from "@/lib/api";
import { formatDateTime, humanize } from "@/lib/format";
import { useSession } from "@/lib/session";

interface Parent extends Values { id: string; name: string; phone: string; email: string | null; occupation: string | null; account: Account | null; children: { id: string; relation: string; isPrimary: boolean; student: { id: string; fullName: string; admissionNumber: string } | null }[] }
const schema = formSchema(z.object({ name: requiredText("the full name", 150), phone: phoneText, email: optionalEmail, occupation: optionalText(100), ...addressShape }));
const groups: FieldGroup[] = [{ fields: [{ name: "name", label: "Full name", required: true, wide: true }, { name: "phone", label: "Phone", kind: "tel", required: true }, { name: "email", label: "Email", kind: "email" }, { name: "occupation", label: "Occupation" }, ...addressFields] }];
const childSchema = formSchema(z.object({ studentId: choice("a student"), relation: choice("a relation"), isPrimary: z.boolean() }));
type Open = "edit" | "child" | "account" | "delete";

function ParentSheet({ id, onClose }: { id: string; onClose: () => void }) {
  const client = useQueryClient();
  const { can } = useSession();
  const [open, setOpen] = useState<Open>();
  const { data: p, error, refetch } = useQuery({ queryKey: ["parent", id], queryFn: () => api.get<Parent>(`/parents/${id}`), staleTime: 0 });
  const refresh = () => Promise.all([["parent", id], ["grid", "/parents"], ["student"]].map((queryKey) => client.invalidateQueries({ queryKey })));
  const close = () => setOpen(undefined);
  const manage = can("parent.manage");
  return (
    <>
      <Sheet open onOpenChange={(o) => !o && onClose()}>
        <SheetContent className="gap-0 data-[side=right]:w-full data-[side=right]:sm:max-w-md">
          <SheetHeader className="border-b"><SheetTitle>{p?.name ?? "Parent"}</SheetTitle><SheetDescription>Parent or guardian</SheetDescription></SheetHeader>
          {error ? <ErrorState error={error} onRetry={() => void refetch()} /> : !p ? <div className="p-4"><FormSkeleton /></div> : (
            <div className="overflow-y-auto [&_dl]:sm:grid-cols-1">
              <Facts items={[["Phone", p.phone], ["Email", p.email], ["Occupation", p.occupation], ["Address", addressOf(p)], ["Portal account", p.account ? <StatusBadge status={p.account.status} /> : "None"], ["Last sign-in", p.account && (formatDateTime(p.account.lastLoginAt) || "Never")]]} />
              <h3 className="border-t px-4 pt-3 text-sm font-semibold">Children</h3>
              <ul className="px-4 py-2 text-sm">{p.children.length === 0 && <li className="text-muted-foreground">No children linked yet.</li>}{p.children.map((c) => <li key={c.id} className="flex justify-between gap-3 py-1.5">{c.student ? <Link href={`/app/students/${c.student.id}`} className="truncate font-medium text-primary hover:underline">{c.student.fullName}</Link> : <span className="text-muted-foreground">Archived student</span>}<span className="text-muted-foreground">{humanize(c.relation)}</span></li>)}</ul>
              {manage && <div className="flex flex-wrap gap-2 border-t p-4"><Button size="sm" variant="outline" onClick={() => setOpen("edit")}><Pencil /> Edit</Button><Button size="sm" variant="outline" onClick={() => setOpen("child")}><UserPlus /> Link child</Button>{!p.account && <Button size="sm" variant="outline" onClick={() => setOpen("account")}><KeyRound /> Create account</Button>}{!p.account && p.children.length === 0 && <Button size="sm" variant="destructive" onClick={() => setOpen("delete")}><Trash2 /> Delete</Button>}</div>}
            </div>
          )}
        </SheetContent>
      </Sheet>
      {p && open === "edit" && <FormSheet wide title="Edit parent" description={p.name} groups={groups} schema={schema} record={p} submitLabel="Save changes" onClose={close} onSubmit={async (v) => { await api.patch(`/parents/${id}`, v); toast.success("Changes saved"); await refresh(); }} />}
      {p && open === "child" && <FormSheet title="Link child" description={`${p.name} will see this student in the parent portal.`} groups={[{ fields: [{ name: "studentId", label: "Student", lookup: studentLookup, required: true }, { name: "relation", label: "Relation", kind: "select", options: relations, required: true }, { name: "isPrimary", label: "Primary contact", kind: "switch" }] }]} schema={childSchema} submitLabel="Link child" onClose={close} onSubmit={async (v) => { await api.post(`/parents/${id}/children`, v); toast.success("Child linked"); await refresh(); }} />}
      {p && open === "account" && <PortalAccountSheet path={`/parents/${id}`} name={p.name} email={p.email} onClose={close} onDone={refresh} />}
      {p && open === "delete" && <ConfirmDialog open onOpenChange={(o) => !o && close()} destructive title={`Delete ${p.name}?`} description="They are not linked to any student." confirmLabel="Delete" onConfirm={async () => { await api.delete(`/parents/${id}`); await client.invalidateQueries({ queryKey: ["grid", "/parents"] }); onClose(); }} />}
    </>
  );
}
export function ParentsPage() {
  const client = useQueryClient();
  const { can } = useSession();
  const linked = useSearchParams().get("open");
  const [open, setOpen] = useState<string | undefined>(linked ?? undefined);
  const config = useMemo<GridConfig<GridRow>>(() => ({
    module: "parents", title: "Parents", endpoint: "/parents", defaultSort: "name:asc", onRowOpen: (r) => setOpen(r.id), empty: { title: "No parents yet", description: "Parents are added when a student is registered." },
    columns: [{ key: "name", header: "Name", type: "text", width: 210, pinned: "start" }, { key: "phone", header: "Phone", type: "text", width: 150 }, { key: "email", header: "Email", type: "text", width: 220 }, { key: "children", header: "Children", type: "text", width: 240, queryable: false, render: (r) => (r.children as string[]).join(", ") || "–" }, { key: "accountStatus", header: "Account", type: "enum", width: 120, options: asOptions(["active", "invited", "inactive"]), render: (r) => (r.accountStatus ? <StatusBadge status={String(r.accountStatus)} /> : "–") }, { key: "occupation", header: "Occupation", type: "text", width: 150, hidden: true }, { key: "city", header: "City", type: "text", width: 130, hidden: true }],
  }), []);
  return (
    <>
      <PageHeader title="Parents" description="Parents and guardians, and the children linked to them" actions={can("parent.manage") && <Button size="sm" onClick={() => setOpen("new")}><Plus /> Add parent</Button>} />
      <CommonDataGrid config={config} />
      {open === "new" ? <FormSheet wide title="Add parent" description="You can link children after saving." groups={groups} schema={schema} submitLabel="Add parent" onClose={() => setOpen((o) => (o === "new" ? undefined : o))} onSubmit={async (v) => { const { id } = await api.post<{ id: string }>("/parents", v); toast.success("Parent added"); await client.invalidateQueries({ queryKey: ["grid", "/parents"] }); setOpen(id); }} /> : open && <ParentSheet key={open} id={open} onClose={() => setOpen(undefined)} />}
    </>
  );
}
