"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { z } from "zod";
import { CommonDataGrid } from "@/components/data-grid/common-data-grid";
import type { GridConfig, GridRow } from "@/components/data-grid/types";
import { FormSkeleton } from "@/components/feedback/loaders";
import { ErrorState, StatusBadge } from "@/components/feedback/states";
import { FormSheet, formSchema, type FieldGroup, type Values } from "@/components/forms/record-form";
import { PageHeader } from "@/components/layout/page";
import { Button, buttonVariants } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { DocumentsPanel, Facts, type DocumentRow } from "@/features/records/panels";
import { addressFields, addressOf, addressShape, asOptions, classField, parentLookup, personFields, personShape, relations, sessionField } from "@/features/records/people-fields";
import { choice, optionalChoice, optionalEmail, optionalText, phoneText, requiredText } from "@/features/resources/schemas";
import { api } from "@/lib/api";
import { formatDate, formatDateTime, humanize } from "@/lib/format";
import { useSession } from "@/lib/session";

interface Application extends Values { id: string; fullName: string; applicationNumber: string; status: string; className: string; sessionName: string; gender: string | null; dateOfBirth: string | null; guardianName: string; guardianRelation: string; guardianPhone: string; guardianEmail: string | null; previousSchool: string | null; notes: string | null; reviewNote: string | null; createdAt: string; classId: string; studentId: string | null; documents: DocumentRow[]; nextStatuses: string[] }
const shape = { sessionId: choice("a session"), classId: choice("a class"), ...personShape, ...addressShape, previousSchool: optionalText(200), guardianName: requiredText("the guardian's name", 150).min(2, "Enter the full name"), guardianRelation: choice("a relation"), guardianPhone: phoneText, guardianEmail: optionalEmail, notes: optionalText(1000) };
const groups: FieldGroup[] = [
  { title: "Applying for", fields: [sessionField, classField] }, { title: "Applicant", fields: [...personFields, { name: "previousSchool", label: "Previous school", wide: true }] },
  { title: "Parent or guardian", fields: [{ name: "guardianName", label: "Full name", required: true }, { name: "guardianRelation", label: "Relation", kind: "select", options: relations, required: true }, { name: "guardianPhone", label: "Phone", kind: "tel", required: true }, { name: "guardianEmail", label: "Email", kind: "email" }] },
  { title: "Address and notes", fields: [...addressFields, { name: "notes", label: "Notes", kind: "multiline" }] },
];
const createGroups: FieldGroup[] = [{ title: "Applying for", fields: [...groups[0]!.fields, { name: "status", label: "Record as", kind: "select", required: true, options: [{ value: "enquiry", label: "Enquiry" }, { value: "applied", label: "Application" }] }] }, ...groups.slice(1)];
const createSchema = formSchema(z.object({ ...shape, status: choice("a status") }));
const editSchema = formSchema(z.object(shape));
const steps: Record<string, string> = { applied: "Mark as applied", under_review: "Start review", approved: "Approve", rejected: "Reject", withdrawn: "Withdraw" };
const noteSchema = (required: boolean) => formSchema(z.object({ note: required ? requiredText("a reason", 500) : optionalText(500) }));
const enrolSchema = formSchema(z.object({ sectionId: choice("a section"), rollNumber: optionalText(20), admissionNumber: optionalText(30), parentId: optionalChoice }));

function ApplicationSheet({ id, onClose }: { id: string; onClose: () => void }) {
  const client = useQueryClient();
  const { can } = useSession();
  const [open, setOpen] = useState<string>();
  const { data: a, error, refetch } = useQuery({ queryKey: ["admission", id], queryFn: () => api.get<Application>(`/admissions/${id}`), staleTime: 0 });
  const refresh = () => Promise.all([["admission", id], ["grid"]].map((queryKey) => client.invalidateQueries({ queryKey })));
  const close = () => setOpen(undefined);
  const decided = (s: string) => ["approved", "rejected"].includes(s) || ["approved", "rejected"].includes(a?.status ?? "");
  const allowed = (a?.nextStatuses ?? []).filter((s) => can(decided(s) ? "admission.approve" : "admission.update"));
  const editable = a && can("admission.update") && !["enrolled", "withdrawn", "rejected"].includes(a.status);
  return (
    <>
      <Sheet open onOpenChange={(o) => !o && onClose()}>
        <SheetContent className="gap-0 data-[side=right]:w-full data-[side=right]:sm:max-w-lg">
          <SheetHeader className="border-b"><SheetTitle className="flex items-center gap-2">{a?.fullName ?? "Application"}{a && <StatusBadge status={a.status} />}</SheetTitle><SheetDescription>{a ? `${a.applicationNumber} · ${a.className} · ${a.sessionName}` : "Loading details"}</SheetDescription></SheetHeader>
          {error ? <ErrorState error={error} onRetry={() => void refetch()} /> : !a ? <div className="p-4"><FormSkeleton rows={6} /></div> : (
            <div className="space-y-4 overflow-y-auto pb-4 [&_dl]:sm:grid-cols-1">
              <Facts items={[["Date of birth", formatDate(a.dateOfBirth)], ["Gender", a.gender && humanize(a.gender)], ["Guardian", `${a.guardianName} (${humanize(a.guardianRelation).toLowerCase()})`], ["Guardian phone", a.guardianPhone], ["Guardian email", a.guardianEmail], ["Address", addressOf(a)], ["Previous school", a.previousSchool], ["Notes", a.notes], ["Review note", a.reviewNote], ["Received", formatDateTime(a.createdAt)]]} />
              <div className="flex flex-wrap gap-2 px-4">
                {a.status === "approved" && can("admission.approve") && <Button size="sm" onClick={() => setOpen("enrol")}>Enrol student</Button>}
                {allowed.map((s) => <Button key={s} size="sm" variant={s === "rejected" || s === "withdrawn" ? "destructive" : s === "approved" ? "default" : "outline"} onClick={() => setOpen(s)}>{steps[s]}</Button>)}
                {editable && <Button size="sm" variant="outline" onClick={() => setOpen("edit")}>Edit details</Button>}
                {a.studentId && can("student.view") && <Link href={`/app/students/${a.studentId}`} className={buttonVariants({ size: "sm" })}>Open student profile</Link>}
              </div>
              <div className="px-4"><DocumentsPanel documents={a.documents} category="student_document" canEdit={!a.studentId && can("admission.create")} onAdd={async (b) => { await api.post(`/admissions/${id}/documents`, b); await refresh(); }} onRemove={can("student.documents") ? async (d) => { await api.delete(`/students/documents/${d}`); await refresh(); } : undefined} /></div>
            </div>
          )}
        </SheetContent>
      </Sheet>
      {a && open === "edit" && <FormSheet wide title="Edit application" description={a.applicationNumber} groups={groups} schema={editSchema} record={a} submitLabel="Save changes" onClose={close} onSubmit={async (v) => { await api.patch(`/admissions/${id}`, v); toast.success("Changes saved"); await refresh(); }} />}
      {a && open && steps[open] && <FormSheet title={steps[open]} description={a.fullName} destructive={open === "rejected" || open === "withdrawn"} groups={[{ fields: [{ name: "note", label: open === "rejected" ? "Reason" : "Note", kind: "multiline", required: open === "rejected" }] }]} schema={noteSchema(open === "rejected")} submitLabel={steps[open]} onClose={close} onSubmit={async (v) => { await api.post(`/admissions/${id}/status`, { ...v, status: open }); toast.success("Application updated"); await refresh(); }} />}
      {a && open === "enrol" && <FormSheet title="Enrol student" description={`Creates the student record for ${a.fullName}, with this application's documents and guardian.`} submitLabel="Enrol student" onClose={close} schema={enrolSchema}
        groups={[{ fields: [{ name: "sectionId", label: `Section of ${a.className}`, required: true, source: { endpoint: `/academics/sections?filter=${encodeURIComponent(JSON.stringify({ op: "and", conditions: [{ field: "className", operator: "equals", value: a.className }] }))}` } }, { name: "rollNumber", label: "Roll number" }, { name: "admissionNumber", label: "Admission number", hint: "Leave empty to create one" }, ...(can("parent.view") ? [{ name: "parentId", label: "Existing parent record", lookup: parentLookup, hint: `Only if a brother or sister is already enrolled. Otherwise ${a.guardianName} is added.` }] : [])] }]}
        onSubmit={async (v) => { const s = await api.post<{ admissionNumber: string }>(`/admissions/${id}/enrol`, { ...v, admissionNumber: v.admissionNumber ?? undefined }); toast.success(`Enrolled as ${s.admissionNumber}`); await refresh(); }} />}
    </>
  );
}
export function AdmissionsPage() {
  const client = useQueryClient();
  const { can } = useSession();
  const [open, setOpen] = useState<string>();
  const config = useMemo<GridConfig<GridRow>>(() => ({
    module: "admissions", title: "Admissions", endpoint: "/admissions", defaultSort: "createdAt:desc", onRowOpen: (r) => setOpen(r.id), empty: { title: "No applications yet", description: "Record an enquiry when a family contacts the school." },
    columns: [{ key: "fullName", header: "Applicant", type: "text", width: 200, pinned: "start" }, { key: "status", header: "Status", type: "enum", width: 130, options: asOptions(["enquiry", "applied", "under_review", "approved", "rejected", "withdrawn", "enrolled"]), render: (r) => <StatusBadge status={String(r.status)} /> }, { key: "className", header: "Class", type: "text", width: 120 }, { key: "sessionName", header: "Session", type: "text", width: 110 }, { key: "guardianName", header: "Guardian", type: "text", width: 180 }, { key: "guardianPhone", header: "Guardian phone", type: "text", width: 160 }, { key: "applicationNumber", header: "Application no.", type: "text", width: 140 }, { key: "createdAt", header: "Received", type: "datetime", width: 180 }],
  }), []);
  return (
    <>
      <PageHeader title="Admissions" description="From first enquiry to enrolled student" actions={can("admission.create") && <Button size="sm" onClick={() => setOpen("new")}><Plus /> Add applicant</Button>} />
      <CommonDataGrid config={config} />
      {open === "new" ? <FormSheet wide title="Add applicant" description="Only the name, class and guardian are needed to start." groups={createGroups} schema={createSchema} defaults={{ status: "enquiry" }} submitLabel="Add applicant" onClose={() => setOpen(undefined)} onSubmit={async (v) => { await api.post("/admissions", v); toast.success("Applicant added"); await client.invalidateQueries({ queryKey: ["grid", "/admissions"] }); }} /> : open && <ApplicationSheet id={open} onClose={() => setOpen(undefined)} />}
    </>
  );
}
