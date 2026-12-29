"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BookOpenText, ChartNoAxesColumn, ClipboardList, Inbox, Pencil, PenLine, Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { z } from "zod";
import { CommonDataGrid } from "@/components/data-grid/common-data-grid";
import type { GridConfig, GridRow } from "@/components/data-grid/types";
import { ConfirmDialog } from "@/components/feedback/confirm-dialog";
import { PageSkeleton } from "@/components/feedback/loaders";
import { EmptyState, ErrorState, StatusBadge } from "@/components/feedback/states";
import { FileLinks, FileList } from "@/components/forms/file-list";
import { FormModal, formSchema, type FormField } from "@/components/forms/record-form";
import { PageHeader } from "@/components/layout/page";
import { Button } from "@/components/ui/button";
import { DateLeaf, MeterList, share } from "@/components/visual/figures";
import { PersonMark } from "@/components/visual/person";
import { Facts, Panel } from "@/features/records/panels";
import { choice, optionalMark, optionalText, requiredDate, requiredText } from "@/features/resources/schemas";
import { api, type StoredFile } from "@/lib/api";
import { formatDate, formatDateTime, localToday } from "@/lib/format";
import { useSession } from "@/lib/session";

type Attached = { fileId: string; file: { originalName: string } | null }[];
interface Submission { id: string; answer: string | null; status: "submitted" | "returned" | "graded"; isLate: boolean; submittedAt: string; marks: string | null; feedback: string | null; files: Attached }
interface Work { studentId: string; fullName: string; rollNumber: string | null; submission: Submission | null }
interface Homework { [key: string]: unknown; id: string; title: string; instructions: string | null; assignedOn: string; dueOn: string; allowLate: boolean; maxMarks: string | null; files: Attached; section: { name: string; class: { name: string } }; subject: { name: string }; creator: { name: string } | null; canManage: boolean; canGrade: boolean; work: Work[] }
interface Target { id: string; label: string; subjects: { id: string; name: string }[] }

const stored = (files: Attached): StoredFile[] => files.map((f) => ({ id: f.fileId, name: f.file?.originalName ?? "File" }));
const plainMarks = (v: string | null) => (v === null ? null : String(Number(v)));
const shape = { title: requiredText("a title", 200), instructions: optionalText(10_000), assignedOn: requiredDate, dueOn: requiredDate, maxMarks: optionalMark, allowLate: z.boolean() };
const ordered = (v: { assignedOn: string; dueOn: string }) => v.dueOn >= v.assignedOn;
const order = { path: ["dueOn"], message: "Must not be before the start date" };
const editSchema = formSchema(z.object(shape).refine(ordered, order));
const createSchema = formSchema(z.object({ ...shape, target: choice("a class and subject") }).refine(ordered, order));
const fields: FormField[] = [{ name: "title", label: "Title", required: true, wide: true }, { name: "instructions", label: "Instructions", kind: "multiline" }, { name: "assignedOn", label: "Given on", kind: "date", required: true, hint: "Students see it from this day" }, { name: "dueOn", label: "Due", kind: "date", required: true, min: (v) => v.assignedOn as string }, { name: "maxMarks", label: "Marks", hint: "Leave empty for feedback only" }, { name: "allowLate", label: "Accept late work", kind: "switch" }];

const changed = (files: StoredFile[], before: Parameters<typeof stored>[0] = []) => files.map((f) => f.id).join() !== stored(before).map((f) => f.id).join();

function HomeworkModal({ record, onClose }: { record?: Homework; onClose: () => void }) {
  const client = useQueryClient();
  const [files, setFiles] = useState<StoredFile[]>(() => stored(record?.files ?? []));
  const targets = useQuery({ queryKey: ["homework-targets"], enabled: !record, queryFn: () => api.get<Target[]>("/homework/targets") });
  const options = (targets.data ?? []).flatMap((t) => t.subjects.map((s) => ({ value: `${t.id}|${s.id}`, label: `${t.label}, ${s.name}` })));
  const target: FormField = { name: "target", label: "Class and subject", kind: "select", options, required: true, wide: true, hint: targets.error ? "The choices could not be loaded. Close and try again." : targets.data && !options.length ? "You have no subjects assigned in the current session" : undefined };
  return (
    <FormModal size="md" dirty={changed(files, record?.files)} title={record ? "Edit homework" : "Give homework"} description={record ? record.title : "Everyone in the section can see it."} groups={[{ fields: record ? fields : [target, ...fields] }]} schema={record ? editSchema : createSchema} record={record && { ...record, maxMarks: plainMarks(record.maxMarks) }} defaults={{ assignedOn: localToday(), allowLate: true }} submitLabel={record ? "Save changes" : "Give homework"} onClose={onClose} aliases={{ sectionId: "target", subjectId: "target" }}
      onSubmit={async ({ target: chosen, ...v }) => {
        const body = { ...v, fileIds: files.map((f) => f.id) };
        const [sectionId, subjectId] = String(chosen).split("|");
        if (record) await api.patch(`/homework/${record.id}`, body); else await api.post("/homework", { ...body, sectionId, subjectId });
        toast.success(record ? "Changes saved" : "Homework given");
        await Promise.all([["grid", "/homework"], ["homework"]].map((queryKey) => client.invalidateQueries({ queryKey })));
      }}><FileList category="homework" files={files} onChange={setFiles} /></FormModal>
  );
}
export function HomeworkPage() {
  const router = useRouter();
  const { can } = useSession();
  const [open, setOpen] = useState(false);
  const config = useMemo<GridConfig<GridRow>>(() => ({
    module: "homework", title: "Homework", endpoint: "/homework", defaultSort: "dueOn:desc", onRowOpen: (r) => router.push(`/app/homework/${r.id}`), empty: { title: "No homework yet" },
    columns: [{ key: "title", header: "Title", type: "text", width: 240, pinned: "start" }, { key: "subjectName", header: "Subject", type: "text", width: 180, mark: "thing" }, { key: "className", header: "Class", type: "text", width: 110 }, { key: "sectionName", header: "Section", type: "text", width: 100 }, { key: "dueOn", header: "Due", type: "date", width: 130 }, { key: "assignedOn", header: "Given on", type: "date", width: 130 }, { key: "teacherName", header: "Given by", type: "text", width: 180, mark: "person" }, { key: "maxMarks", header: "Marks", type: "number", width: 90, hidden: true }],
  }), [router]);
  return <><PageHeader title="Homework" description="Tasks, submissions and feedback" actions={can("homework.create") && <Button size="sm" onClick={() => setOpen(true)}><Plus /> Give homework</Button>} /><CommonDataGrid config={config} />{open && <HomeworkModal onClose={() => setOpen(false)} />}</>;
}
const Result = ({ work, max }: { work: Submission | null; max: string | null }) => !work ? <StatusBadge status="none" label="Not submitted" /> : <span className="flex items-center gap-2">{work.marks !== null && <span className="text-sm font-medium tabular-nums">{plainMarks(work.marks)} / {plainMarks(max)}</span>}{work.isLate && <StatusBadge status="late" />}<StatusBadge status={work.status} /></span>;
const Answer = ({ work }: { work: Submission }) => <div className="space-y-3 text-sm">{work.answer && <p className="whitespace-pre-wrap">{work.answer}</p>}{work.files.length > 0 && <FileLinks files={stored(work.files)} />}<p className="text-xs text-muted-foreground">Sent {formatDateTime(work.submittedAt)}</p></div>;

function ReviewModal({ row, max, onClose }: { row: Work; max: string | null; onClose: () => void }) {
  const client = useQueryClient();
  const work = row.submission!;
  const schema = useMemo(() => formSchema(z.object({ status: choice("a result"), marks: optionalMark.default(null), feedback: optionalText(2000) }).superRefine((v, ctx) => {
    if (v.status === "returned" && !v.feedback) ctx.addIssue({ code: "custom", path: ["feedback"], message: "Say what should change" });
    if (v.status === "graded" && max !== null && v.marks === null) ctx.addIssue({ code: "custom", path: ["marks"], message: "Enter the marks" });
    if (v.status === "graded" && max !== null && Number(v.marks) > Number(max)) ctx.addIssue({ code: "custom", path: ["marks"], message: `Not more than ${Number(max)}` });
  })), [max]);
  return (
    <FormModal title="Review work" description={row.fullName} schema={schema} submitLabel="Save review" onClose={onClose} defaults={{ status: "graded", marks: plainMarks(work.marks), feedback: work.feedback }}
      groups={[{ fields: [{ name: "status", label: "Result", kind: "select", options: [{ value: "graded", label: max === null ? "Accept" : "Give marks" }, { value: "returned", label: "Return for changes" }], required: true }, ...(max === null ? [] : [{ name: "marks", label: `Marks out of ${Number(max)}`, required: true, max: Number(max), showIf: (v: Record<string, unknown>) => v.status === "graded" }]), { name: "feedback", label: "Feedback", kind: "multiline" }] }]}
      onSubmit={async (v) => { await api.post(`/homework/submissions/${work.id}/review`, max === null ? { ...v, marks: null } : v); toast.success("Review saved"); await client.invalidateQueries({ queryKey: ["homework"] }); }}>
      <section className="rounded-lg border p-3"><h2 className="mb-2 text-sm font-semibold">Submitted work</h2><Answer work={work} /></section>
    </FormModal>
  );
}
const submitSchema = formSchema(z.object({ answer: z.string().trim().max(20_000) }));
function SubmitModal({ homework, work, onClose }: { homework: Homework; work: Submission | null; onClose: () => void }) {
  const client = useQueryClient();
  const [files, setFiles] = useState<StoredFile[]>(() => stored(work?.files ?? []));
  return <FormModal size="md" dirty={changed(files, work?.files)} title={work ? "Change your work" : "Submit work"} description={homework.title} groups={[{ fields: [{ name: "answer", label: "Answer", kind: "multiline", hint: "Write here, attach files, or both" }] }]} schema={submitSchema} defaults={{ answer: work?.answer ?? "" }} submitLabel="Submit" onClose={onClose} onSubmit={async (v) => { await api.put(`/homework/${homework.id}/submission`, { ...v, fileIds: files.map((f) => f.id) }); toast.success("Work submitted"); await client.invalidateQueries({ queryKey: ["homework"] }); }}><FileList category="submission" files={files} onChange={setFiles} /></FormModal>;
}
export function HomeworkDetail({ id }: { id: string }) {
  const router = useRouter();
  const client = useQueryClient();
  const { can, user } = useSession();
  const [open, setOpen] = useState<"edit" | "delete" | "submit" | Work>();
  const { data: h, error, refetch } = useQuery({ queryKey: ["homework", id], queryFn: () => api.get<Homework>(`/homework/${id}`) });
  if (error) return <ErrorState error={error} onRetry={() => void refetch()} />;
  if (!h) return <PageSkeleton />;
  const staff = user.userType === "staff";
  const close = () => setOpen(undefined);
  const own = !staff ? h.work : [];
  const mine = own[0];
  const closed = localToday() > h.dueOn && !h.allowLate && mine?.submission?.status !== "returned";
  const sent = h.work.filter((w) => w.submission);
  const marked = sent.filter((w) => w.submission!.status === "graded").length;
  const late = sent.filter((w) => w.submission!.isLate).length;
  return (
    <>
      <PageHeader title={h.title} description={`${h.subject.name}, ${h.section.class.name} – ${h.section.name}`} media={<DateLeaf date={h.dueOn} />} actions={h.canManage && <><Button size="sm" variant="outline" onClick={() => setOpen("edit")}><Pencil /> Edit</Button><Button size="sm" variant="outline" onClick={() => setOpen("delete")}><Trash2 /> Delete</Button></>} />
      <div className="stagger grid items-start gap-4 lg:grid-cols-[1fr_20rem]">
        <div className="min-w-0 space-y-4">
          {(h.instructions || h.files.length > 0) && <Panel title="Instructions" icon={BookOpenText}><div className="space-y-4 px-4 py-4 text-sm leading-relaxed">{h.instructions && <p className="max-w-prose whitespace-pre-wrap">{h.instructions}</p>}<FileLinks files={stored(h.files)} /></div></Panel>}
          {staff ? (
            <Panel title={`Submissions, ${sent.length} of ${h.work.length}`} icon={Inbox}>{h.work.length === 0 ? <EmptyState title="No students in this section" className="py-8" /> : <ul className="sheet-rows divide-y">{h.work.map((w) => <li key={w.studentId} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2"><span className="flex min-w-0 items-center gap-3 text-sm"><PersonMark name={w.fullName} /><span><span className="block font-medium">{w.fullName}</span>{w.rollNumber && <span className="text-xs text-muted-foreground">Roll no. {w.rollNumber}</span>}</span></span><span className="flex items-center gap-2"><Result work={w.submission} max={h.maxMarks} />{w.submission && h.canGrade && <Button size="sm" variant="outline" aria-label={`Review ${w.fullName}`} onClick={() => setOpen(w)}>Review</Button>}</span></li>)}</ul>}</Panel>
          ) : own.map((w) => (
            <Panel key={w.studentId} title={user.userType === "student" ? "Your work" : w.fullName} icon={PenLine} actions={<Result work={w.submission} max={h.maxMarks} />}>
              <div className="space-y-4 px-4 py-4">
                {w.submission ? <Answer work={w.submission} /> : <p className="text-sm text-muted-foreground">{closed ? "The deadline has passed." : "Nothing submitted yet."}</p>}
                {w.submission?.feedback && <p className="rounded-lg border-l-3 border-area bg-area/8 px-3 py-2 text-sm"><span className="font-semibold">Feedback: </span>{w.submission.feedback}</p>}
                {can("homework.submit") && !closed && w.submission?.status !== "graded" && <Button onClick={() => setOpen("submit")}>{w.submission ? "Change your work" : "Submit work"}</Button>}
              </div>
            </Panel>
          ))}
        </div>
        <div className="space-y-4">
          <Panel title="Task" icon={ClipboardList}><Facts items={[["Due", formatDate(h.dueOn)], ["Given on", formatDate(h.assignedOn)], ["Given by", h.creator?.name], ["Marks", plainMarks(h.maxMarks) ?? "Feedback only"], ["Late work", h.allowLate ? "Accepted" : "Not accepted"]]} /></Panel>
          {staff && h.work.length > 0 && (
            <Panel title="Progress" icon={ChartNoAxesColumn}><div className="p-4"><MeterList items={[
              { id: "in", label: "Handed in", value: share(sent.length, h.work.length), text: String(sent.length) },
              { id: "done", label: "Marked", value: share(marked, h.work.length), text: String(marked), tone: "good" },
              { id: "late", label: "Handed in late", value: share(late, h.work.length), text: String(late), tone: "warn" },
            ]} /></div></Panel>
          )}
        </div>
      </div>
      {open === "edit" && <HomeworkModal record={h} onClose={close} />}
      {open === "submit" && <SubmitModal homework={h} work={mine?.submission ?? null} onClose={close} />}
      {typeof open === "object" && <ReviewModal row={open} max={h.maxMarks} onClose={close} />}
      {open === "delete" && <ConfirmDialog open onOpenChange={(o) => !o && close()} destructive title={`Delete ${h.title}?`} description={sent.length ? `${sent.length} students already submitted work. They will no longer see it.` : "Students will no longer see it."} confirmLabel="Delete" onConfirm={async () => { await api.delete(`/homework/${id}`); await client.invalidateQueries({ queryKey: ["grid", "/homework"] }); router.push("/app/homework"); }} />}
    </>
  );
}
