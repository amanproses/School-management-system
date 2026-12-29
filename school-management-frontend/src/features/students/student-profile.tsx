"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeftRight, Ellipsis, GraduationCap, HeartPulse, History, KeyRound, LogOut, Pencil, Trash2, UserPlus, UserRound, UsersRound } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { z } from "zod";
import { ConfirmDialog } from "@/components/feedback/confirm-dialog";
import { FormSkeleton, PageSkeleton } from "@/components/feedback/loaders";
import { EmptyState, ErrorState, StatusBadge } from "@/components/feedback/states";
import { FormModal, formSchema, type Values } from "@/components/forms/record-form";
import { PageHeader } from "@/components/layout/page";
import { PersonMark, ThingMark } from "@/components/visual/person";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { StudentResults } from "@/features/exams/result-pages";
import { StudentAccount } from "@/features/fees/student-account";
import { DocumentsPanel, Facts, Panel, PhotoEditor, PortalAccountModal, type Account, type DocumentRow } from "@/features/records/panels";
import { addressOf, asOptions, parentLookup, relations, sectionField } from "@/features/records/people-fields";
import { choice, optionalText, requiredDate } from "@/features/resources/schemas";
import { api } from "@/lib/api";
import { formatDate, formatDateTime, humanize, localToday } from "@/lib/format";
import { useSession } from "@/lib/session";
import { StudentAttendanceSummary } from "@/features/attendance/student-summary";
import { StudentTransportCard } from "@/features/transport/transport-pages";
import { EditStudentModal } from "./student-form";

interface Enrollment { id: string; status: string; rollNumber: string | null; sectionId: string; enrolledOn: string; endedOn: string | null; session: { name: string }; class: { name: string }; section: { name: string } }
interface ParentLink { id: string; relation: string; isPrimary: boolean; parent: { id: string; name: string; phone: string; email: string | null } }
interface Student extends Values { id: string; fullName: string; admissionNumber: string; status: string; photoFileId: string | null; currentEnrollmentId: string | null; email: string | null; dateOfBirth: string | null; gender: string | null; admittedOn: string; leftOn: string | null; enrollments: Enrollment[]; parents: ParentLink[]; documents: DocumentRow[]; account: Account | null }
interface Activity { id: string; action: string; userName: string | null; createdAt: string; before: Values | null; after: Values | null }

const placementSchema = formSchema(z.object({ sectionId: choice("a section"), rollNumber: optionalText(20) }));
const leaveSchema = formSchema(z.object({ status: choice("what happened"), leftOn: requiredDate, reason: optionalText(500) }).refine((v) => v.status === "graduated" || v.reason, { path: ["reason"], message: "Give a reason" }));
const linkSchema = formSchema(z.object({ parentId: choice("a parent"), relation: choice("a relation"), isPrimary: z.boolean() }));

function ActivityList({ id }: { id: string }) {
  const { data, error, refetch } = useQuery({ queryKey: ["student-activity", id], queryFn: () => api.get<Activity[]>(`/students/${id}/activity`), staleTime: 0 });
  if (error) return <ErrorState error={error} onRetry={() => void refetch()} />;
  if (!data) return <div className="p-4"><FormSkeleton /></div>;
  if (!data.length) return <EmptyState title="No activity yet" className="py-8" />;
  return <ol className="px-4 py-4">{data.map((a) => {
    const fields = a.before && a.after ? Object.keys(a.after).filter((k) => !/Id$|^id$|^fullName$/.test(k)) : [];
    return <li key={a.id} className="relative flex flex-wrap justify-between gap-x-4 border-l-2 border-border pb-4 pl-5 text-sm before:absolute before:top-1 before:-left-[7px] before:size-3 before:rounded-full before:border-2 before:border-card before:bg-area last:border-transparent last:pb-0"><span><span className="font-medium">{humanize(a.action.replace(".", ": ").replaceAll("_", " "))}</span>{fields.length > 0 && <span className="text-muted-foreground"> ({fields.map((f) => humanize(f.replace(/([A-Z])/g, " $1").toLowerCase())).join(", ")})</span>}</span><span className="text-xs text-muted-foreground">{a.userName ? `${a.userName}, ` : ""}{formatDateTime(a.createdAt)}</span></li>;
  })}</ol>;
}
type Open = "edit" | "section" | "leave" | "account" | "link" | "archive";
export function StudentProfile({ id }: { id: string }) {
  const { can, user } = useSession();
  const router = useRouter();
  const client = useQueryClient();
  const [open, setOpen] = useState<Open>();
  const [unlinking, setUnlinking] = useState<ParentLink>();
  const { data: s, error, refetch } = useQuery({ queryKey: ["student", id], queryFn: () => api.get<Student>(`/students/${id}`) });
  if (error) return <ErrorState error={error} onRetry={() => void refetch()} />;
  if (!s) return <PageSkeleton />;
  const refresh = () => Promise.all([["student", id], ["student-activity", id], ["grid"]].map((queryKey) => client.invalidateQueries({ queryKey })));
  const close = () => setOpen(undefined);
  const current = s.enrollments.find((e) => e.id === s.currentEnrollmentId);
  const active = s.status === "active";
  const portal = user.userType === "parent" || user.userType === "student";
  const actions: { key: Open; label: string; icon: typeof Pencil; show: boolean; destructive?: boolean }[] = [
    { key: "section", label: "Change section", icon: ArrowLeftRight, show: active && can("student.update") && current?.status === "active" }, { key: "account", label: "Create portal account", icon: KeyRound, show: active && !s.account && can("student.update") },
    { key: "leave", label: "Record leaving", icon: LogOut, show: active && can("student.promote"), destructive: true }, { key: "archive", label: "Archive", icon: Trash2, show: !active && can("student.delete"), destructive: true },
  ];
  const menu = actions.filter((a) => a.show);
  return (
    <>
      <PageHeader title={s.fullName} badge={<StatusBadge status={s.status} />} description={[s.admissionNumber, current && `${current.class.name} – ${current.section.name}`, current?.rollNumber && `Roll no. ${current.rollNumber}`].filter(Boolean).join(" · ")}
        media={<PhotoEditor name={s.fullName} fileId={s.photoFileId} canEdit={can("student.update")} onSave={async (photoFileId) => { await api.patch(`/students/${id}`, { photoFileId }); await refresh(); }} />}
        actions={<>{can("student.update") && <Button size="sm" variant="outline" onClick={() => setOpen("edit")}><Pencil /> Edit</Button>}
          {menu.length > 0 && <DropdownMenu><DropdownMenuTrigger render={<Button size="icon-sm" variant="outline" aria-label="More actions" />}><Ellipsis /></DropdownMenuTrigger><DropdownMenuContent align="end" className="w-52">{menu.map((a) => <DropdownMenuItem key={a.key} variant={a.destructive ? "destructive" : "default"} onClick={() => setOpen(a.key)}><a.icon /> {a.label}</DropdownMenuItem>)}</DropdownMenuContent></DropdownMenu>}
        </>} />
      <Tabs defaultValue="overview">
        <TabsList className="max-w-full justify-start overflow-x-auto"><TabsTrigger value="overview">Overview</TabsTrigger><TabsTrigger value="academic">Academic history</TabsTrigger>{can("attendance.view") && <TabsTrigger value="attendance">Attendance</TabsTrigger>}{can("exam.view") && <TabsTrigger value="results">Results</TabsTrigger>}{can("fee.view") && <TabsTrigger value="fees">Fees</TabsTrigger>}{can("transport.view") && <TabsTrigger value="transport">Transport</TabsTrigger>}{(portal || can("parent.view")) && <TabsTrigger value="parents">Parents</TabsTrigger>}{(portal || can("student.documents")) && <TabsTrigger value="documents">Documents</TabsTrigger>}{can("audit.view") && <TabsTrigger value="activity">Activity</TabsTrigger>}</TabsList>
        <TabsContent value="overview" className="grid items-start gap-4 lg:grid-cols-3">
          <div className="min-w-0 space-y-4 lg:col-span-2">
            <Panel title="Personal" icon={UserRound}><Facts items={[["Gender", s.gender && humanize(s.gender)], ["Date of birth", formatDate(s.dateOfBirth)], ["Blood group", s.bloodGroup as string], ["Nationality", s.nationality as string], ["Phone", s.phone as string], ["Email", s.email], ["Address", addressOf(s)]]} /></Panel>
            {Boolean(s.medicalNotes) && <Panel title="Medical notes" icon={HeartPulse}><p className="px-4 py-4 text-sm leading-relaxed whitespace-pre-wrap">{s.medicalNotes as string}</p></Panel>}
          </div>
          <div className="min-w-0 space-y-4">
            <Panel title="Admission" icon={GraduationCap}><Facts items={[["Admission number", s.admissionNumber], ["Admitted on", formatDate(s.admittedOn)], ["Previous school", s.previousSchool as string], ["Left on", formatDate(s.leftOn)], ["Reason for leaving", s.leavingReason as string]]} /></Panel>
            {s.account && <Panel title="Portal account" icon={KeyRound}><Facts items={[["Email", s.account.email], ["Status", <StatusBadge key="s" status={s.account.status} />], ["Last sign-in", formatDateTime(s.account.lastLoginAt) || "Never"]]} /></Panel>}
          </div>
        </TabsContent>
        <TabsContent value="academic"><Panel title="Academic history" icon={History}><ul className="sheet-rows divide-y">{s.enrollments.map((e) => <li key={e.id} className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm"><ThingMark name={e.class.name} className="size-9 text-xs" /><span className="min-w-0 flex-1"><span className="block font-semibold">{e.class.name} – {e.section.name}</span><span className="text-xs text-muted-foreground">{e.session.name}{e.rollNumber && ` · Roll no. ${e.rollNumber}`}</span></span><span className="flex items-center gap-2 text-xs text-muted-foreground">{formatDate(e.enrolledOn)}{e.endedOn && ` to ${formatDate(e.endedOn)}`}<StatusBadge status={e.status} /></span></li>)}</ul></Panel></TabsContent>
        <TabsContent value="attendance"><StudentAttendanceSummary studentId={id} /></TabsContent>
        <TabsContent value="results"><StudentResults studentId={id} /></TabsContent>
        <TabsContent value="fees"><StudentAccount studentId={id} /></TabsContent>
        <TabsContent value="transport"><StudentTransportCard studentId={id} /></TabsContent>
        <TabsContent value="parents"><Panel title="Parents and guardians" icon={UsersRound} actions={can("parent.manage") && <Button size="sm" variant="outline" onClick={() => setOpen("link")}><UserPlus /> Link parent</Button>}><ul className="sheet-rows divide-y">{s.parents.map((p) => <li key={p.id} className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm"><PersonMark name={p.parent.name} /><span className="min-w-0 flex-1">{can("parent.view") ? <Link href={`/app/parents?open=${p.parent.id}`} className="font-semibold text-area hover:underline">{p.parent.name}</Link> : <span className="font-medium">{p.parent.name}</span>}<span className="block text-xs text-muted-foreground">{[humanize(p.relation), p.parent.phone, p.parent.email].filter(Boolean).join(" · ")}</span></span><span className="flex items-center gap-2">{p.isPrimary && <StatusBadge status="primary" label="Primary contact" />}{can("parent.manage") && s.parents.length > 1 && <Button size="sm" variant="ghost" onClick={() => setUnlinking(p)}>Remove</Button>}</span></li>)}</ul></Panel></TabsContent>
        <TabsContent value="documents"><DocumentsPanel documents={s.documents} category="student_document" canEdit={can("student.documents")} onAdd={async (b) => { await api.post(`/students/${id}/documents`, b); await refresh(); }} onRemove={async (d) => { await api.delete(`/students/documents/${d}`); await refresh(); }} /></TabsContent>
        <TabsContent value="activity"><Panel title="Activity" icon={History}><ActivityList id={id} /></Panel></TabsContent>
      </Tabs>
      {open === "edit" && <EditStudentModal student={s} onClose={close} onDone={refresh} />}
      {open === "section" && current && <FormModal title="Change section" description="Corrects the class or section in the current session. To move to the next year, use Promote." groups={[{ fields: [sectionField, { name: "rollNumber", label: "Roll number" }] }]} schema={placementSchema} defaults={{ sectionId: current.sectionId, rollNumber: current.rollNumber }} submitLabel="Save changes" onClose={close} onSubmit={async (v) => { await api.put(`/students/${id}/section`, v); toast.success("Section changed"); await refresh(); }} />}
      {open === "leave" && <FormModal destructive title="Record leaving" description={`${s.fullName} will no longer be active, and any portal account is closed. The record and its history are kept.`} groups={[{ fields: [{ name: "status", label: "What happened", kind: "select", options: asOptions(["transferred", "withdrawn", "graduated"]), required: true }, { name: "leftOn", label: "Last day", kind: "date", required: true }, { name: "reason", label: "Reason", kind: "multiline" }] }]} schema={leaveSchema} defaults={{ leftOn: localToday() }} submitLabel="Record leaving" onClose={close} onSubmit={async (v) => { await api.post(`/students/${id}/leave`, v); toast.success("Leaving recorded"); await refresh(); }} />}
      {open === "account" && <PortalAccountModal path={`/students/${id}`} name={s.fullName} email={s.email} onClose={close} onDone={refresh} />}
      {open === "link" && <FormModal title="Link parent" description="Choose a parent who is already registered. New parents are added on the Parents screen." groups={[{ fields: [{ name: "parentId", label: "Parent", lookup: parentLookup, required: true }, { name: "relation", label: "Relation", kind: "select", options: relations, required: true }, { name: "isPrimary", label: "Primary contact", kind: "switch" }] }]} schema={linkSchema} submitLabel="Link parent" onClose={close} onSubmit={async ({ parentId, ...v }) => { await api.post(`/parents/${String(parentId)}/children`, { ...v, studentId: id }); toast.success("Parent linked"); await refresh(); }} />}
      {open === "archive" && <ConfirmDialog open onOpenChange={(o) => !o && close()} destructive title={`Archive ${s.fullName}?`} description="The student will no longer appear in lists. The admission number stays reserved." confirmLabel="Archive" onConfirm={async () => { await api.delete(`/students/${id}`); toast.success("Student archived"); await client.invalidateQueries({ queryKey: ["grid"] }); router.push("/app/students"); }} />}
      {unlinking && <ConfirmDialog open onOpenChange={(o) => !o && setUnlinking(undefined)} destructive title={`Remove ${unlinking.parent.name}?`} description={`They will no longer see ${s.fullName} in the parent portal.`} confirmLabel="Remove" onConfirm={async () => { await api.delete(`/parents/links/${unlinking.id}`); await refresh(); }} />}
    </>
  );
}
