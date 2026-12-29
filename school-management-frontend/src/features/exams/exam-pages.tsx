"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarClock, CalendarRange, LockOpen, Pencil, Plus, Send, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { z } from "zod";
import { CommonDataGrid } from "@/components/data-grid/common-data-grid";
import type { GridConfig, GridRow } from "@/components/data-grid/types";
import { ConfirmDialog } from "@/components/feedback/confirm-dialog";
import { PageSkeleton } from "@/components/feedback/loaders";
import { EmptyState, ErrorState, StatusBadge } from "@/components/feedback/states";
import { FormModal, formSchema, useOptions } from "@/components/forms/record-form";
import { PageHeader } from "@/components/layout/page";
import { Button } from "@/components/ui/button";
import { Facts, Panel } from "@/features/records/panels";
import { asOptions, sessionField } from "@/features/records/people-fields";
import { choice, optionalChoice, requiredDate, requiredText } from "@/features/resources/schemas";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { DateLeaf, SplitBar } from "@/components/visual/figures";
import { useSession } from "@/lib/session";
import { cn } from "@/lib/utils";
import { Stages } from "@/components/visual/stages";
import { PapersEditor, type Paper } from "./papers-editor";

export interface Exam { [key: string]: unknown; id: string; name: string; startsOn: string; endsOn: string; status: string; examTypeId: string; gradeScaleId: string; type: { name: string }; session: { name: string }; gradeScale: { name: string }; classes: { id: string; name: string }[]; papers: Paper[]; progress: { open: number; submitted: number; returned: number; approved: number } | null; missingSheets: number }
const shape = { name: requiredText("a name", 120), examTypeId: choice("a type"), gradeScaleId: optionalChoice, startsOn: requiredDate, endsOn: requiredDate, classIds: z.array(z.string()).min(1, "Choose at least one class") };
const ordered = (v: { startsOn: string; endsOn: string }) => v.endsOn >= v.startsOn;
const order = { path: ["endsOn"], message: "Must not be before the first day" };
const editSchema = formSchema(z.object(shape).refine(ordered, order));
const createSchema = formSchema(z.object({ sessionId: choice("a session"), ...shape }).refine(ordered, order));

function ExamModal({ record, onClose }: { record?: Exam; onClose: () => void }) {
  const client = useQueryClient();
  const router = useRouter();
  const classes = useOptions({ endpoint: "/academics/classes?sort=sortOrder:asc" });
  return <FormModal size="md" title={record ? "Edit examination" : "Add examination"} description={record ? record.name : "Families see it once you open it for marks."} schema={record ? editSchema : createSchema} record={record && { ...record, classIds: record.classes.map((c) => c.id) }} submitLabel={record ? "Save changes" : "Add examination"} onClose={onClose}
    groups={[{ fields: [{ name: "name", label: "Name", required: true, wide: true, placeholder: "Half-yearly Examination" }, ...(record ? [] : [sessionField]), { name: "examTypeId", label: "Type", required: true, source: { endpoint: "/exams/types" } }, { name: "gradeScaleId", label: "Grade scale", hint: "Leave empty for the default", source: { endpoint: "/exams/grade-scales" } }, { name: "startsOn", label: "First day", kind: "date", required: true }, { name: "endsOn", label: "Last day", kind: "date", required: true, min: (v) => v.startsOn as string }, { name: "classIds", label: "Classes", kind: "checkboxes", required: true, options: classes.data ?? [] }] }]}
    onSubmit={async (v) => {
      const saved = record ? await api.patch<{ id: string }>(`/exams/${record.id}`, v) : await api.post<{ id: string }>("/exams", v);
      toast.success(record ? "Changes saved" : "Examination added");
      await Promise.all([["grid", "/exams"], ["exam"]].map((queryKey) => client.invalidateQueries({ queryKey })));
      if (!record) router.push(`/app/exams/${saved.id}`);
    }} />;
}
export function ExamsPage() {
  const router = useRouter();
  const { can, user } = useSession();
  const [open, setOpen] = useState(false);
  const config = useMemo<GridConfig<GridRow>>(() => ({
    module: "examinations", title: "Examinations", endpoint: "/exams", defaultSort: "startsOn:desc", onRowOpen: (r) => router.push(`/app/exams/${r.id}`), empty: { title: "No examinations yet" },
    columns: [{ key: "name", header: "Name", type: "text", width: 260, pinned: "start", mark: "thing" }, { key: "typeName", header: "Type", type: "text", width: 170 }, { key: "startsOn", header: "First day", type: "date", width: 130 }, { key: "endsOn", header: "Last day", type: "date", width: 130 }, { key: "status", header: "Status", type: "enum", width: 140, options: asOptions(["draft", "marks_entry", "published"]), render: (r) => <StatusBadge status={String(r.status)} /> }, { key: "sessionName", header: "Session", type: "text", width: 120 }],
  }), [router]);
  return <><PageHeader title="Examinations" description={user.userType === "staff" ? "Papers, marks and results" : "Dates, times and papers"} actions={can("exam.create") && <Button size="sm" onClick={() => setOpen(true)}><Plus /> Add examination</Button>} /><CommonDataGrid config={config} />{open && <ExamModal onClose={() => setOpen(false)} />}</>;
}
const clock = (t: string) => t.slice(0, 5);
const stages = ["Plan the papers", "Enter and approve marks", "Results published"];
const stageAt: Record<string, number> = { draft: 0, marks_entry: 1, published: 3 };
export function ExamDetail({ id }: { id: string }) {
  const router = useRouter();
  const client = useQueryClient();
  const { can } = useSession();
  const [open, setOpen] = useState<"edit" | "delete" | "open" | "publish" | { classId: string }>();
  const { data: e, error, refetch } = useQuery({ queryKey: ["exam", id], queryFn: () => api.get<Exam>(`/exams/${id}`), staleTime: 0 });
  if (error) return <ErrorState error={error} onRetry={() => void refetch()} />;
  if (!e) return <PageSkeleton />;
  const close = () => setOpen(undefined);
  const refresh = () => Promise.all([["exam", id], ["grid"]].map((queryKey) => client.invalidateQueries({ queryKey })));
  const edit = can("exam.create") && e.status !== "published";
  const p = e.progress;
  const waiting = p ? p.open + p.submitted + p.returned : 0;
  return (
    <>
      <PageHeader title={e.name} description={`${e.type.name}, ${e.session.name}`} badge={<StatusBadge status={e.status} />} actions={<>
        {edit && <Button size="sm" variant="outline" onClick={() => setOpen("edit")}><Pencil /> Edit</Button>}
        {edit && e.status === "draft" && <><Button size="sm" variant="outline" onClick={() => setOpen("delete")}><Trash2 /> Delete</Button><Button size="sm" onClick={() => setOpen("open")}><LockOpen /> Open for marks</Button></>}
        {edit && e.missingSheets > 0 && <Button size="sm" variant="outline" onClick={() => setOpen("open")}>Add missing sheets</Button>}
        {can("exam.publish") && e.status === "marks_entry" && <Button size="sm" disabled={waiting > 0 || e.missingSheets > 0} title={waiting ? "Every mark sheet must be approved first" : undefined} onClick={() => setOpen("publish")}><Send /> Publish results</Button>}
      </>} />
      <div className="stagger space-y-4">
        <Panel title="Overview" icon={CalendarRange} actions={p && e.status !== "draft" && <Button size="sm" variant="outline" onClick={() => router.push(e.status === "published" ? "/app/exams/results" : "/app/exams/marks")}>{e.status === "published" ? "See results" : "See mark sheets"}</Button>}>
          <Stages steps={stages} at={stageAt[e.status] ?? 0} className="border-b" />
          <Facts items={[["Dates", `${formatDate(e.startsOn)} to ${formatDate(e.endsOn)}`], ["Grade scale", e.gradeScale.name], ["Classes", String(e.classes.length)], ["Papers", String(e.papers.length)]]} />
          {p && e.status !== "draft" && <div className="border-t px-4 py-4"><p className="mb-2.5 text-sm font-semibold">Mark sheets</p><SplitBar label="Mark sheets" parts={[{ name: "Sheets approved", value: p.approved, text: `${p.approved} of ${p.approved + waiting}`, color: "var(--success)" }, { name: "Waiting for review", value: p.submitted, text: String(p.submitted), color: "var(--marigold)" }, { name: "Not submitted", value: p.open + p.returned, text: String(p.open + p.returned), color: "var(--muted-foreground)" }]} /></div>}
        </Panel>
        <div className={cn("grid items-start gap-4", e.classes.length > 1 && "xl:grid-cols-2")}>
        {e.classes.map((c) => {
          const papers = e.papers.filter((x) => x.classId === c.id);
          if (typeof open === "object" && open.classId === c.id) return <div key={c.id} className="col-span-full"><PapersEditor exam={e} classId={c.id} className={c.name} papers={papers} onClose={close} onSaved={refresh} /></div>;
          return (
            <Panel key={c.id} title={c.name} actions={edit && <Button size="sm" variant="outline" aria-label={`Set papers for ${c.name}`} onClick={() => setOpen({ classId: c.id })}><CalendarClock /> {papers.length ? "Change papers" : "Add papers"}</Button>}>
              {papers.length === 0 ? <EmptyState title="No papers yet" className="py-6" /> : <ul className="sheet-rows divide-y">{papers.map((x) => <li key={x.id} className="flex items-center gap-3.5 px-4 py-2.5 text-sm"><DateLeaf date={x.date} /><span className="min-w-0 flex-1"><span className="block font-semibold">{x.subject.name}</span><span className="block text-xs text-muted-foreground tabular-nums">{clock(x.startsAt)} to {clock(x.endsAt)}{x.room && `, ${x.room.name}`}</span></span><span className="shrink-0 text-right text-xs text-muted-foreground tabular-nums">{Number(x.maxMarks)} marks, {Number(x.passMarks)} to pass</span></li>)}</ul>}
            </Panel>
          );
        })}
        </div>
      </div>
      {open === "edit" && <ExamModal record={e} onClose={close} />}
      {open === "delete" && <ConfirmDialog open onOpenChange={(o) => !o && close()} destructive title={`Delete ${e.name}?`} description="The examination and its papers are removed." confirmLabel="Delete" onConfirm={async () => { await api.delete(`/exams/${id}`); await client.invalidateQueries({ queryKey: ["grid", "/exams"] }); router.push("/app/exams"); }} />}
      {open === "open" && <ConfirmDialog open onOpenChange={(o) => !o && close()} title={e.status === "draft" ? "Open for marks?" : "Add missing sheets?"} description={e.status === "draft" ? "Teachers can enter marks, and families see the timetable. After this, subjects and maximum marks are fixed." : "Sections that got students since then get their mark sheets."} confirmLabel={e.status === "draft" ? "Open for marks" : "Add sheets"} onConfirm={async () => { const { sheets } = await api.post<{ sheets: number }>(`/exams/${id}/open`); toast.success(`${sheets} mark sheets created`); await refresh(); }} />}
      {open === "publish" && <ConfirmDialog open onOpenChange={(o) => !o && close()} title="Publish results?" description="Students and parents see their report cards at once. After this, marks change only through a correction with a reason." confirmLabel="Publish results" onConfirm={async () => { const { reportCards } = await api.post<{ reportCards: number }>(`/exams/${id}/publish`); toast.success(`${reportCards} report cards published`); await refresh(); }} />}
    </>
  );
}
