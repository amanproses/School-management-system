"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeftRight, Award, Briefcase, GraduationCap, KeyRound, LogOut, Pencil, Plus, Presentation, Trash2, UserPlus, UserRound } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { z } from "zod";
import { CommonDataGrid } from "@/components/data-grid/common-data-grid";
import type { GridConfig, GridRow } from "@/components/data-grid/types";
import { ConfirmDialog } from "@/components/feedback/confirm-dialog";
import { PageSkeleton } from "@/components/feedback/loaders";
import { ErrorState, StatusBadge } from "@/components/feedback/states";
import { FormModal, formSchema, type Values } from "@/components/forms/record-form";
import { PageHeader } from "@/components/layout/page";
import { Button, buttonVariants } from "@/components/ui/button";
import { ThingMark } from "@/components/visual/person";
import { DocumentsPanel, Facts, Panel, PhotoEditor, type Account, type DocumentRow } from "@/features/records/panels";
import { addressOf, asOptions, sectionField, sessionField, teacherLookup } from "@/features/records/people-fields";
import { choice, emailText, optionalChoice, requiredDate } from "@/features/resources/schemas";
import { api } from "@/lib/api";
import { formatDate, formatDateTime, formatMoney, humanize, localToday } from "@/lib/format";
import { useSession } from "@/lib/session";
import { EditStaffModal, formatQualification, useRoleOptions, type Qualification } from "./staff-form";

export function StaffPage() {
  const router = useRouter();
  const { can } = useSession();
  const config = useMemo<GridConfig<GridRow>>(() => ({
    module: "employees", title: "Staff", endpoint: "/employees", defaultSort: "fullName:asc", onRowOpen: (r) => router.push(`/app/staff/${r.id}`), empty: { title: "No staff yet", description: "Register teachers and other staff." },
    columns: [
      { key: "fullName", header: "Name", type: "text", width: 210, pinned: "start", mark: "person" }, { key: "employeeCode", header: "Staff code", type: "text", width: 120 }, { key: "isTeacher", header: "Teacher", type: "boolean", width: 100 }, { key: "departmentName", header: "Department", type: "text", width: 150 }, { key: "designationName", header: "Designation", type: "text", width: 160 }, { key: "phone", header: "Phone", type: "text", width: 150 },
      { key: "status", header: "Status", type: "enum", width: 110, options: asOptions(["active", "on_leave", "left"]), render: (r) => <StatusBadge status={String(r.status)} /> }, { key: "accountStatus", header: "Account", type: "enum", width: 110, options: asOptions(["active", "invited", "inactive"]), render: (r) => (r.accountStatus ? <StatusBadge status={String(r.accountStatus)} /> : "–") },
      { key: "email", header: "Email", type: "text", width: 220, hidden: true }, { key: "joinedOn", header: "Joined", type: "date", width: 130, hidden: true }, { key: "salary", header: "Salary", type: "money", width: 130, permission: "employee.salary.view", hidden: true },
    ],
  }), [router]);
  return <><PageHeader title="Staff" description={can("employee.view") ? "Teachers and all other staff" : "Teachers at the school"} actions={can(["employee.create", "teacher.create"]) && <Link href="/app/staff/new" className={buttonVariants({ size: "sm" })}><UserPlus /> Register staff</Link>} /><CommonDataGrid config={config} /></>;
}
interface Assignment { id: string; session: { name: string; isCurrent: boolean }; section: { name: string; class: { name: string } }; subject: { name: string } | null }
interface Employee extends Values { id: string; fullName: string; employeeCode: string; status: string; isTeacher: boolean; photoFileId: string | null; email: string | null; gender: string | null; dateOfBirth: string | null; joinedOn: string; leftOn: string | null; experienceYears: number | null; salary?: string | null; qualifications: Qualification[]; assignments: Assignment[]; documents: DocumentRow[]; account: Account | null }
type Open = "edit" | "left" | "account" | "archive";
const leftSchema = formSchema(z.object({ leftOn: requiredDate }));
const accountSchema = formSchema(z.object({ email: emailText, roleIds: z.array(z.string()).min(1, "Choose at least one role") }));

export function StaffProfile({ id }: { id: string }) {
  const router = useRouter();
  const client = useQueryClient();
  const { can, school } = useSession();
  const [open, setOpen] = useState<Open>();
  const roles = useRoleOptions(open === "account");
  const { data: e, error, refetch } = useQuery({ queryKey: ["employee", id], queryFn: () => api.get<Employee>(`/employees/${id}`) });
  if (error) return <ErrorState error={error} onRetry={() => void refetch()} />;
  if (!e) return <PageSkeleton />;
  const refresh = () => Promise.all([["employee", id], ["grid"]].map((queryKey) => client.invalidateQueries({ queryKey })));
  const close = () => setOpen(undefined);
  const [edit, left] = [can("employee.update"), e.status === "left"];
  return (
    <>
      <PageHeader title={e.fullName} badge={<StatusBadge status={e.status} />} description={[e.employeeCode, e.designationName as string, e.departmentName as string].filter(Boolean).join(" · ")}
        media={<PhotoEditor name={e.fullName} fileId={e.photoFileId} canEdit={edit} onSave={async (photoFileId) => { await api.patch(`/employees/${id}`, { photoFileId }); await refresh(); }} />}
        actions={<>
          {edit && <Button size="sm" variant="outline" onClick={() => setOpen("edit")}><Pencil /> Edit</Button>}{!left && !e.account && can("user.manage") && <Button size="sm" variant="outline" onClick={() => setOpen("account")}><KeyRound /> Create account</Button>}
          {!left && edit && <Button size="sm" variant="outline" onClick={() => setOpen("left")}><LogOut /> Record leaving</Button>}{left && can("employee.delete") && <Button size="sm" variant="destructive" onClick={() => setOpen("archive")}><Trash2 /> Archive</Button>}
        </>} />
      <div className="stagger grid items-start gap-4 lg:grid-cols-3">
        <div className="min-w-0 space-y-4 lg:col-span-2">
          <Panel title="Details" icon={UserRound}><Facts items={[["Phone", e.phone as string], ["Email", e.email], ["Gender", e.gender && humanize(e.gender)], ["Date of birth", formatDate(e.dateOfBirth)], ["Emergency contact", e.emergencyContact as string], ["Address", addressOf(e)]]} /></Panel>
          {e.isTeacher && <Panel title="Classes and subjects" icon={Presentation} actions={can("teacher.assign") && <Link href="/app/staff/assignments" className={buttonVariants({ size: "sm", variant: "outline" })}>Manage assignments</Link>}>{e.assignments.length ? <ul className="grid gap-2 p-4 sm:grid-cols-2">{e.assignments.map((a) => <li key={a.id} className="flex items-center gap-3 rounded-lg border px-3 py-2 text-sm"><ThingMark name={a.section.class.name} className="size-9 text-xs" /><span className="min-w-0 flex-1"><span className="block truncate font-semibold">{a.section.class.name} – {a.section.name}</span><span className="block truncate text-xs text-muted-foreground">{a.subject?.name ?? "Class teacher"}</span></span><span className="text-xs text-muted-foreground">{a.session.name}</span></li>)}</ul> : <p className="px-4 py-3 text-sm text-muted-foreground">No classes assigned yet.</p>}</Panel>}
          {edit && <DocumentsPanel documents={e.documents} category="employee_document" canEdit onAdd={async (b) => { await api.post(`/employees/${id}/documents`, b); await refresh(); }} onRemove={async (d) => { await api.delete(`/employees/documents/${d}`); await refresh(); }} />}
        </div>
        <div className="min-w-0 space-y-4">
          <Panel title="Employment" icon={Briefcase}><Facts items={[["Joined on", formatDate(e.joinedOn)], ["Left on", formatDate(e.leftOn)], ["Experience", e.experienceYears !== null && `${e.experienceYears} years`], ["Salary", e.salary ? formatMoney(e.salary, school?.currency, school?.locale) : null], ["Account", e.account && <StatusBadge status={e.account.status} />], ["Last sign-in", e.account && (formatDateTime(e.account.lastLoginAt) || "Never")]]} /></Panel>
          <Panel title="Qualifications" icon={GraduationCap}>{e.qualifications.length ? <ul className="space-y-2.5 px-4 py-4 text-sm">{e.qualifications.map((q, i) => <li key={i} className="flex gap-2.5"><Award aria-hidden className="mt-0.5 size-4 shrink-0 text-area" /><span>{formatQualification(q)}</span></li>)}</ul> : <p className="px-4 py-3 text-sm text-muted-foreground">Nothing recorded yet.</p>}</Panel>
        </div>
      </div>
      {open === "edit" && <EditStaffModal employee={e} onClose={close} onDone={refresh} />}
      {open === "left" && <FormModal destructive title="Record leaving" description={`${e.fullName} will no longer be able to sign in. Current classes must be given to someone else first.`} groups={[{ fields: [{ name: "leftOn", label: "Last day", kind: "date", required: true }] }]} schema={leftSchema} defaults={{ leftOn: localToday() }} submitLabel="Record leaving" onClose={close} onSubmit={async (v) => { await api.post(`/employees/${id}/left`, v); toast.success("Leaving recorded"); await refresh(); }} />}
      {open === "account" && <FormModal title="Create account" description={`${e.fullName} will get an email with a link to choose a password.`} groups={[{ fields: [{ name: "email", label: "Sign-in email", kind: "email", required: true }, { name: "roleIds", label: "Roles", kind: "checkboxes", options: roles, required: true }] }]} schema={accountSchema} defaults={{ email: e.email }} submitLabel="Send invitation" onClose={close} onSubmit={async (v) => { const { invitationSent } = await api.post<{ invitationSent: boolean }>(`/employees/${id}/account`, v); if (invitationSent) toast.success("Invitation sent"); else toast.warning("Account created, but the email could not be sent."); await refresh(); }} />}
      {open === "archive" && <ConfirmDialog open onOpenChange={(o) => !o && close()} destructive title={`Archive ${e.fullName}?`} description="They will no longer appear in lists." confirmLabel="Archive" onConfirm={async () => { await api.delete(`/employees/${id}`); await client.invalidateQueries({ queryKey: ["grid"] }); router.push("/app/staff"); }} />}
    </>
  );
}
const assignSchema = formSchema(z.object({ sessionId: choice("a session"), sectionId: choice("a section"), subjectId: optionalChoice, employeeId: choice("a teacher") }));
const reassignSchema = formSchema(z.object({ employeeId: choice("a teacher") }));
export function AssignmentsPage() {
  const client = useQueryClient();
  const { can } = useSession();
  const [open, setOpen] = useState<{ kind: "add" } | { kind: "change" | "remove"; row: GridRow }>();
  const refresh = () => Promise.all([["grid"], ["employee"]].map((queryKey) => client.invalidateQueries({ queryKey })));
  const close = () => setOpen(undefined);
  const config = useMemo<GridConfig<GridRow>>(() => ({
    module: "assignments", title: "Teaching assignments", endpoint: "/employees/assignments", defaultSort: "classOrder:asc,sectionName:asc", empty: { title: "No assignments yet", description: "Teachers see only the students in classes assigned to them." },
    columns: [{ key: "className", header: "Class", type: "text", width: 160, pinned: "start", mark: "thing" }, { key: "sectionName", header: "Section", type: "text", width: 100 }, { key: "subjectName", header: "Subject", type: "text", width: 180, render: (r) => (r.subjectName as string | null) ?? <StatusBadge status="info" label="Class teacher" /> }, { key: "teacherName", header: "Teacher", type: "text", width: 210, mark: "person" }, { key: "sessionName", header: "Session", type: "text", width: 120 }],
    rowActions: [{ label: "Change teacher", icon: ArrowLeftRight, permission: "teacher.assign", onSelect: (row) => setOpen({ kind: "change", row }) }, { label: "Remove", icon: Trash2, permission: "teacher.assign", destructive: true, onSelect: (row) => setOpen({ kind: "remove", row }) }],
  }), []);
  const label = (r: GridRow) => `${String(r.className)} – ${String(r.sectionName)}, ${r.subjectName ? String(r.subjectName) : "class teacher"}`;
  return (
    <>
      <PageHeader title="Teaching assignments" description="Who teaches what, and the class teacher of each section" actions={can("teacher.assign") && <Button size="sm" onClick={() => setOpen({ kind: "add" })}><Plus /> Assign teacher</Button>} />
      <CommonDataGrid config={config} />
      {open?.kind === "add" && <FormModal title="Assign teacher" description="Leave the subject empty to make this person the class teacher." groups={[{ fields: [sessionField, sectionField, { name: "subjectId", label: "Subject", source: { endpoint: "/academics/subjects" }, hint: "Must be one of the class's subjects" }, { name: "employeeId", label: "Teacher", lookup: teacherLookup, required: true }] }]} schema={assignSchema} submitLabel="Assign teacher" onClose={close} onSubmit={async (v) => { await api.post("/employees/assignments", v); toast.success("Teacher assigned"); await refresh(); }} />}
      {open?.kind === "change" && <FormModal title="Change teacher" description={label(open.row)} groups={[{ fields: [{ name: "employeeId", label: "New teacher", lookup: teacherLookup, required: true }] }]} schema={reassignSchema} submitLabel="Change teacher" onClose={close} onSubmit={async (v) => { await api.patch(`/employees/assignments/${open.row.id}`, v); toast.success("Teacher changed"); await refresh(); }} />}
      {open?.kind === "remove" && <ConfirmDialog open onOpenChange={(o) => !o && close()} destructive title="Remove this assignment?" description={`${label(open.row)}. The teacher will no longer see this class unless they have another assignment in it.`} confirmLabel="Remove" onConfirm={async () => { await api.delete(`/employees/assignments/${open.row.id}`); await refresh(); }} />}
    </>
  );
}
