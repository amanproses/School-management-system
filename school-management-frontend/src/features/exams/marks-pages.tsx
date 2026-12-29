"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, PenLine, Undo2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { z } from "zod";
import { CommonDataGrid } from "@/components/data-grid/common-data-grid";
import type { GridConfig, GridRow } from "@/components/data-grid/types";
import { ConfirmDialog } from "@/components/feedback/confirm-dialog";
import { LoadingButton, PageSkeleton } from "@/components/feedback/loaders";
import { EmptyState, ErrorState, StatusBadge } from "@/components/feedback/states";
import { nativeProps } from "@/components/forms/fields";
import { FormModal, formSchema } from "@/components/forms/record-form";
import { PageHeader } from "@/components/layout/page";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Meter, share } from "@/components/visual/figures";
import { PersonMark } from "@/components/visual/person";
import { Panel } from "@/features/records/panels";
import { asOptions } from "@/features/records/people-fields";
import { StatusPicker } from "@/features/records/status-picker";
import { markText, optionalText, reasonText, requiredText } from "@/features/resources/schemas";
import { api, messageOf } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";

type MarkStatus = "present" | "absent" | "exempt";
interface Row { studentId: string; fullName: string; admissionNumber: string; rollNumber: string | null; markId: string | null; status: MarkStatus | null; marks: string | null; remark: string | null }
interface Sheet { id: string; status: string; reviewNote: string | null; examName: string; examStatus: string; className: string; sectionName: string; subjectName: string; date: string; maxMarks: string; passMarks: string; canEnter: boolean; canReview: boolean; canCorrect: boolean; rows: Row[] }
interface Edit { status: MarkStatus; marks: string; remark: string }

export function SheetsPage() {
  const router = useRouter();
  const config = useMemo<GridConfig<GridRow>>(() => ({
    module: "mark-sheets", title: "Mark sheets", endpoint: "/exams/sheets", defaultSort: "date:desc", onRowOpen: (r) => router.push(`/app/exams/marks/${r.id}`), empty: { title: "No mark sheets", description: "They appear when an examination is opened for marks." },
    columns: [{ key: "subjectName", header: "Subject", type: "text", width: 200, pinned: "start", mark: "thing" }, { key: "className", header: "Class", type: "text", width: 110 }, { key: "sectionName", header: "Section", type: "text", width: 100 }, { key: "examName", header: "Examination", type: "text", width: 230 }, { key: "date", header: "Date", type: "date", width: 130 }, { key: "status", header: "Status", type: "enum", width: 130, options: asOptions(["open", "submitted", "returned", "approved"]), render: (r) => <StatusBadge status={String(r.status)} /> }, { key: "maxMarks", header: "Maximum", type: "number", width: 110, hidden: true }, { key: "submittedAt", header: "Submitted", type: "datetime", width: 180, hidden: true }],
  }), [router]);
  return <><PageHeader title="Marks" description="One sheet for each paper and section" /><CommonDataGrid config={config} /></>;
}
const marksInput = (max: number) => nativeProps({ input: "number", min: 0, max });
const returnSchema = formSchema(z.object({ note: requiredText("what should change", 500) }));
export function CorrectionModal({ markId, title, max, value, onClose, onDone }: { markId: string; title: string; max: string; value: { status: MarkStatus; marks: string | null; remark: string | null }; onClose: () => void; onDone: () => Promise<unknown> }) {
  const schema = useMemo(() => formSchema(z.object({ status: z.string().min(1, "Choose"), marks: z.union([z.literal(""), markText]), remark: optionalText(255), reason: reasonText }).refine((v) => v.status !== "present" || (v.marks !== "" && Number(v.marks) <= Number(max)), { path: ["marks"], message: `Enter marks up to ${Number(max)}` })), [max]);
  return <FormModal title="Correct marks" description={title} schema={schema} submitLabel="Save correction" onClose={onClose} defaults={{ status: value.status, marks: value.marks === null ? "" : String(Number(value.marks)), remark: value.remark }}
    groups={[{ fields: [{ name: "status", label: "Student was", kind: "select", options: asOptions(["present", "absent", "exempt"]), required: true }, { name: "marks", label: `Marks out of ${Number(max)}`, required: true, max: Number(max), showIf: (v) => v.status === "present" }, { name: "remark", label: "Remark" }, { name: "reason", label: "Reason", kind: "multiline", required: true, hint: "Kept in the history. The student gets a new version of the report card." }] }]}
    onSubmit={async (v) => { await api.post(`/exams/marks/${markId}/correct`, v.status === "present" ? v : { ...v, marks: null }); toast.success("Marks corrected"); await onDone(); }} />;
}
export function MarkSheetPage({ id }: { id: string }) {
  const client = useQueryClient();
  const [edits, setEdits] = useState<Record<string, Edit>>({});
  const [busy, setBusy] = useState<"save" | "submit">();
  const [problem, setProblem] = useState<string>();
  const [open, setOpen] = useState<"return" | "approve" | "submit" | Row>();
  const table = useRef<HTMLUListElement>(null);
  const { data: s, error, refetch } = useQuery({ queryKey: ["mark-sheet", id], queryFn: () => api.get<Sheet>(`/exams/sheets/${id}`), staleTime: 0 });
  const dirty = Object.keys(edits).length > 0;
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  if (error) return <ErrorState error={error} onRetry={() => void refetch()} />;
  if (!s) return <PageSkeleton />;
  const max = Number(s.maxMarks);
  const refresh = () => Promise.all([["mark-sheet", id], ["exam"], ["report-card"], ["grid"]].map((queryKey) => client.invalidateQueries({ queryKey })));
  const valueOf = (r: Row): Edit => edits[r.studentId] ?? { status: r.status ?? "present", marks: r.marks === null ? "" : String(Number(r.marks)), remark: r.remark ?? "" };
  const wrong = (v: Edit) => v.status === "present" && v.marks !== "" && !(/^\d{1,4}(\.\d{1,2})?$/.test(v.marks) && Number(v.marks) <= max);
  const done = s.rows.filter((r) => { const v = valueOf(r); return v.status !== "present" || v.marks !== ""; }).length;
  const scores = s.rows.map(valueOf).filter((v) => v.status === "present" && v.marks !== "" && !wrong(v)).map((v) => Number(v.marks));
  const change = (r: Row, part: Partial<Edit>) => setEdits((e) => ({ ...e, [r.studentId]: { ...valueOf(r), ...part } }));
  const save = async (submit: boolean) => {
    const bad = s.rows.find((r) => wrong(valueOf(r)));
    if (bad) { setProblem(`${bad.fullName}: enter marks from 0 to ${max}`); return; }
    setBusy(submit ? "submit" : "save");
    setProblem(undefined);
    try {
      // A row without marks is not sent, so a half-filled sheet can be saved.
      const marks = Object.entries(edits).filter(([, v]) => v.status !== "present" || v.marks !== "").map(([studentId, v]) => ({ studentId, status: v.status, marks: v.status === "present" ? v.marks : null, remark: v.remark }));
      await api.put(`/exams/sheets/${id}/marks`, { marks, submit });
      toast.success(submit ? "Sent for review" : "Marks saved");
      setEdits({});
      await refresh();
    } catch (e) { setProblem(messageOf(e)); } finally { setBusy(undefined); }
  };
  const next = (from: HTMLInputElement) => { const all = [...(table.current?.querySelectorAll<HTMLInputElement>("input[data-marks]:not(:disabled)") ?? [])]; all[all.indexOf(from) + 1]?.focus(); };
  const review = async (status: "approved" | "returned", note?: unknown) => { await api.post(`/exams/sheets/${id}/review`, { status, note }); toast.success(status === "approved" ? "Marks approved" : "Sheet returned"); await refresh(); };
  const close = () => setOpen(undefined);
  return (
    <>
      <PageHeader title={`${s.subjectName}, ${s.className} – ${s.sectionName}`} description={`${s.examName}, ${formatDate(s.date)}. ${max} marks, ${Number(s.passMarks)} to pass.`} actions={s.canReview && <><Button size="sm" variant="outline" onClick={() => setOpen("return")}><Undo2 /> Return</Button>{s.status === "submitted" && <Button size="sm" onClick={() => setOpen("approve")}><Check /> Approve</Button>}</>} />
      {s.status === "returned" && s.reviewNote && <p className="mb-4 rounded-lg border border-warning/30 bg-warning/8 px-4 py-2.5 text-sm"><span className="font-medium">Returned: </span>{s.reviewNote}</p>}
      <Panel icon={PenLine} title={`Marks, ${done} of ${s.rows.length} students`} actions={<StatusBadge status={s.examStatus === "published" ? "published" : s.status} />}>
        {s.rows.length > 0 && <div className="border-b px-4 py-3"><Meter value={share(done, s.rows.length)} tone={done === s.rows.length ? "good" : "area"} className="h-2" />
          <dl className="mt-2.5 flex flex-wrap gap-x-6 gap-y-1 text-xs">{([["Average", scores.length ? `${(scores.reduce((a, b) => a + b, 0) / scores.length).toFixed(1)}` : "–"], ["Highest", scores.length ? String(Math.max(...scores)) : "–"], ["Lowest", scores.length ? String(Math.min(...scores)) : "–"], ["Below the pass mark", String(scores.filter((x) => x < Number(s.passMarks)).length)]] as const).map(([k, x]) => <div key={k} className="flex gap-1.5"><dt className="text-muted-foreground">{k}</dt><dd className="font-semibold tabular-nums">{x}</dd></div>)}</dl></div>}
        {s.rows.length === 0 ? <EmptyState title="No students in this section" className="py-8" /> : <ul ref={table} className="sheet-rows divide-y">{s.rows.map((r) => {
          const v = valueOf(r);
          return (
            <li key={r.studentId} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2">
              <PersonMark name={r.fullName} />
              <span className="min-w-36 flex-1 text-sm"><span className="font-medium">{r.fullName}</span><span className="block text-xs text-muted-foreground">{r.rollNumber ? `Roll no. ${r.rollNumber}` : r.admissionNumber}</span></span>
              {s.canEnter ? <>
                <Input data-marks aria-label={`Marks for ${r.fullName}`} aria-invalid={wrong(v) || undefined} {...marksInput(max)} className="w-24 text-right tabular-nums" value={v.status === "present" ? v.marks : ""} disabled={v.status !== "present"} onChange={(e) => change(r, { marks: e.target.value.trim() })} onKeyDown={(e) => { marksInput(max).onKeyDown?.(e); if (e.key === "Enter") { e.preventDefault(); next(e.currentTarget); } }} />
                <StatusPicker label={`Status of ${r.fullName}`} options={["present", "absent", "exempt"]} value={v.status} onChange={(x) => change(r, { status: x as MarkStatus })} />
                <Input aria-label={`Remark for ${r.fullName}`} placeholder="Remark" className="w-full sm:w-48" maxLength={255} value={v.remark} onChange={(e) => change(r, { remark: e.target.value })} />
              </> : <>
                {r.remark && <span className="text-sm text-muted-foreground">{r.remark}</span>}
                {r.status === "present" ? <><Meter value={share(Number(r.marks), max)} tone={Number(r.marks) < Number(s.passMarks) ? "bad" : "area"} className="hidden w-32 sm:block" /><span className={cn("min-w-16 text-right text-sm font-semibold tabular-nums", Number(r.marks) < Number(s.passMarks) && "text-destructive")}>{Number(r.marks)} / {max}</span></> : <StatusBadge status={r.status ?? "none"} label={r.status ? undefined : "Not entered"} />}
                {s.canCorrect && r.markId && <Button size="sm" variant="outline" aria-label={`Correct marks of ${r.fullName}`} onClick={() => setOpen(r)}>Correct</Button>}
              </>}
            </li>
          );
        })}</ul>}
        {problem && <p role="alert" className="border-t px-4 py-2 text-sm text-destructive">{problem}</p>}
        {s.canEnter && s.rows.length > 0 && <div className="sticky bottom-0 flex justify-end gap-2 rounded-b-xl border-t bg-card/95 px-4 py-3 backdrop-blur"><LoadingButton size="sm" variant="outline" loading={busy === "save"} disabled={!dirty || Boolean(busy)} onClick={() => void save(false)}>Save</LoadingButton><LoadingButton size="sm" loading={busy === "submit"} disabled={Boolean(busy)} onClick={() => setOpen("submit")}>Submit for review</LoadingButton></div>}
      </Panel>
      {open === "submit" && <ConfirmDialog open onOpenChange={(o) => !o && close()} title="Submit for review?" description={done < s.rows.length ? `${s.rows.length - done} students have no marks yet. Enter marks for everyone first.` : "You cannot change the marks after this, unless the sheet is returned to you."} confirmLabel="Submit" onConfirm={async () => { close(); await save(true); }} />}
      {open === "approve" && <ConfirmDialog open onOpenChange={(o) => !o && close()} title="Approve these marks?" description="Results can be published once every sheet of the examination is approved." confirmLabel="Approve" onConfirm={() => review("approved")} />}
      {open === "return" && <FormModal title="Return for changes" description="The teacher can change the marks and submit them again." groups={[{ fields: [{ name: "note", label: "What should change", kind: "multiline", required: true }] }]} schema={returnSchema} submitLabel="Return sheet" onClose={close} onSubmit={(v) => review("returned", v.note)} />}
      {typeof open === "object" && <CorrectionModal markId={open.markId!} title={`${open.fullName}, ${s.subjectName}`} max={s.maxMarks} value={{ status: open.status!, marks: open.marks, remark: open.remark }} onClose={close} onDone={refresh} />}
    </>
  );
}
