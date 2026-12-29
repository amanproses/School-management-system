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
import { FormModal, formSchema, type FieldGroup, type Values } from "@/components/forms/record-form";
import { PageHeader } from "@/components/layout/page";
import { Button } from "@/components/ui/button";
import { Modal, ModalBody, ModalClose, ModalFooter } from "@/components/ui/modal";
import { Facts, PortalAccountModal, type Account } from "@/features/records/panels";
import { addressFields, addressOf, addressShape, asOptions, relations, studentLookup } from "@/features/records/people-fields";
import { choice, optionalEmail, optionalText, phoneText, requiredText } from "@/features/resources/schemas";
import { PersonMark } from "@/components/visual/person";
import { api } from "@/lib/api";
import { formatDateTime, humanize } from "@/lib/format";
import { useSession } from "@/lib/session";

interface Parent extends Values { id: string; name: string; phone: string; email: string | null; occupation: string | null; account: Account | null; children: { id: string; relation: string; isPrimary: boolean; student: { id: string; fullName: string; admissionNumber: string } | null }[] }
const schema = formSchema(z.object({ name: requiredText("the full name", 150), phone: phoneText, email: optionalEmail, occupation: optionalText(100), ...addressShape }));
const groups: FieldGroup[] = [{ fields: [{ name: "name", label: "Full name", required: true, wide: true }, { name: "phone", label: "Phone", kind: "tel", required: true }, { name: "email", label: "Email", kind: "email" }, { name: "occupation", label: "Occupation" }, ...addressFields] }];
const childSchema = formSchema(z.object({ studentId: choice("a student"), relation: choice("a relation"), isPrimary: z.boolean() }));
type Open = "edit" | "child" | "account" | "delete";

function ParentModal({ id, onClose }: { id: string; onClose: () => void }) {
  const client = useQueryClient();
  const { can } = useSession();
  const [open, setOpen] = useState<Open>();
  const { data: p, error, refetch } = useQuery({ queryKey: ["parent", id], queryFn: () => api.get<Parent>(`/parents/${id}`), staleTime: 0 });
  const refresh = () => Promise.all([["parent", id], ["grid", "/parents"], ["student"]].map((queryKey) => client.invalidateQueries({ queryKey })));
  const close = () => setOpen(undefined);
  const manage = can("parent.manage");
  return (
    <Modal title={p?.name ?? "Parent"} description="Parent or guardian" onClose={onClose}>
      {error ? <ErrorState error={error} onRetry={() => void refetch()} /> : !p ? <ModalBody><FormSkeleton /></ModalBody> : (
        <>
        <ModalBody className="px-2 py-1">
          <Facts items={[["Phone", p.phone], ["Email", p.email], ["Occupation", p.occupation], ["Address", addressOf(p)], ["Portal account", p.account ? <StatusBadge status={p.account.status} /> : "None"], ["Last sign-in", p.account && (formatDateTime(p.account.lastLoginAt) || "Never")]]} />
          <h3 className="border-t px-4 pt-3 text-sm font-semibold">Children</h3>
          <ul className="px-4 py-2 text-sm">{p.children.length === 0 && <li className="text-muted-foreground">No children linked yet.</li>}{p.children.map((c) => <li key={c.id} className="flex items-center gap-3 py-2"><PersonMark name={c.student?.fullName ?? "?"} />{c.student ? <Link href={`/app/students/${c.student.id}`} className="min-w-0 flex-1 truncate font-semibold text-area hover:underline">{c.student.fullName}</Link> : <span className="flex-1 text-muted-foreground">Archived student</span>}<span className="text-muted-foreground">{humanize(c.relation)}</span></li>)}</ul>
        </ModalBody>
        <ModalFooter>
          <ModalClose />
          {manage && <>{!p.account && p.children.length === 0 && <Button variant="destructive" onClick={() => setOpen("delete")}><Trash2 /> Delete</Button>}{!p.account && <Button variant="outline" onClick={() => setOpen("account")}><KeyRound /> Create account</Button>}<Button variant="outline" onClick={() => setOpen("child")}><UserPlus /> Link child</Button><Button onClick={() => setOpen("edit")}><Pencil /> Edit</Button></>}
        </ModalFooter>
        </>
      )}
      {p && open === "edit" && <FormModal size="md" title="Edit parent" description={p.name} groups={groups} schema={schema} record={p} submitLabel="Save changes" onClose={close} onSubmit={async (v) => { await api.patch(`/parents/${id}`, v); toast.success("Changes saved"); await refresh(); }} />}
      {p && open === "child" && <FormModal title="Link child" description={`${p.name} will see this student in the parent portal.`} groups={[{ fields: [{ name: "studentId", label: "Student", lookup: studentLookup, required: true }, { name: "relation", label: "Relation", kind: "select", options: relations, required: true }, { name: "isPrimary", label: "Primary contact", kind: "switch" }] }]} schema={childSchema} submitLabel="Link child" onClose={close} onSubmit={async (v) => { await api.post(`/parents/${id}/children`, v); toast.success("Child linked"); await refresh(); }} />}
      {p && open === "account" && <PortalAccountModal path={`/parents/${id}`} name={p.name} email={p.email} onClose={close} onDone={refresh} />}
      {p && open === "delete" && <ConfirmDialog open onOpenChange={(o) => !o && close()} destructive title={`Delete ${p.name}?`} description="They are not linked to any student." confirmLabel="Delete" onConfirm={async () => { await api.delete(`/parents/${id}`); await client.invalidateQueries({ queryKey: ["grid", "/parents"] }); onClose(); }} />}
    </Modal>
  );
}
export function ParentsPage() {
  const client = useQueryClient();
  const { can } = useSession();
  const linked = useSearchParams().get("open");
  const [open, setOpen] = useState<string | undefined>(linked ?? undefined);
  const config = useMemo<GridConfig<GridRow>>(() => ({
    module: "parents", title: "Parents", endpoint: "/parents", defaultSort: "name:asc", onRowOpen: (r) => setOpen(r.id), empty: { title: "No parents yet", description: "Parents are added when a student is registered." },
    columns: [{ key: "name", header: "Name", type: "text", width: 210, pinned: "start", mark: "person" }, { key: "phone", header: "Phone", type: "text", width: 150 }, { key: "email", header: "Email", type: "text", width: 220 }, { key: "children", header: "Children", type: "text", width: 240, queryable: false, render: (r) => (r.children as string[]).length ? <span className="flex flex-wrap gap-1">{(r.children as string[]).map((c, i) => <span key={i} className="inline-flex rounded-md bg-area/10 px-2 py-0.5 text-xs font-medium">{c}</span>)}</span> : "–" }, { key: "accountStatus", header: "Account", type: "enum", width: 120, options: asOptions(["active", "invited", "inactive"]), render: (r) => (r.accountStatus ? <StatusBadge status={String(r.accountStatus)} /> : "–") }, { key: "occupation", header: "Occupation", type: "text", width: 150, hidden: true }, { key: "city", header: "City", type: "text", width: 130, hidden: true }],
  }), []);
  return (
    <>
      <PageHeader title="Parents" description="Parents and guardians, and the children linked to them" actions={can("parent.manage") && <Button size="sm" onClick={() => setOpen("new")}><Plus /> Add parent</Button>} />
      <CommonDataGrid config={config} />
      {open === "new" ? <FormModal size="md" title="Add parent" description="You can link children after saving." groups={groups} schema={schema} submitLabel="Add parent" onClose={() => setOpen((o) => (o === "new" ? undefined : o))} onSubmit={async (v) => { const { id } = await api.post<{ id: string }>("/parents", v); toast.success("Parent added"); await client.invalidateQueries({ queryKey: ["grid", "/parents"] }); setOpen(id); }} /> : open && <ParentModal key={open} id={open} onClose={() => setOpen(undefined)} />}
    </>
  );
}
