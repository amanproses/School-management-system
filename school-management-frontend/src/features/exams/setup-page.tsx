"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Award, Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { z } from "zod";
import { ConfirmDialog } from "@/components/feedback/confirm-dialog";
import { FormSkeleton } from "@/components/feedback/loaders";
import { EmptyState, ErrorState, StatusBadge } from "@/components/feedback/states";
import { nativeProps } from "@/components/forms/fields";
import { FormModal, formSchema } from "@/components/forms/record-form";
import { PageHeader } from "@/components/layout/page";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ResourcePage, type Resource } from "@/features/resources/resource-page";
import { Panel } from "@/features/records/panels";
import { optionalText, requiredText } from "@/features/resources/schemas";
import type { GridRow } from "@/components/data-grid/types";
import { api } from "@/lib/api";
import { useSession } from "@/lib/session";

interface Band { grade: string; from: number | string; remark: string | null }
interface Scale { [key: string]: unknown; id: string; name: string; isDefault: boolean; bands: Band[] }
const types: Resource<GridRow> = {
  key: "exam-types", title: "Exam types", singular: "Exam type", description: "For example unit test or term examination", endpoint: "/exams/types", manage: "exam.create", defaultSort: "name:asc", emptyHint: "Add one before the first examination.",
  columns: [{ key: "name", header: "Name", type: "text", width: 220, pinned: "start", mark: "thing" }, { key: "description", header: "Description", type: "text", width: 320 }, { key: "isActive", header: "Status", type: "boolean", width: 110, render: (r) => <StatusBadge status={r.isActive ? "active" : "inactive"} /> }],
  fields: [{ name: "name", label: "Name", required: true }, { name: "description", label: "Description" }, { name: "isActive", label: "Active", kind: "switch" }],
  schema: formSchema(z.object({ name: requiredText("a name", 80), description: optionalText(255), isActive: z.boolean() })), defaults: { isActive: true },
};
const scaleSchema = formSchema(z.object({ name: requiredText("a name", 80), isDefault: z.boolean() }));
const starter: Band[] = [{ grade: "A", from: 80, remark: "Excellent" }, { grade: "B", from: 60, remark: "Good" }, { grade: "C", from: 33, remark: "Fair" }, { grade: "D", from: 0, remark: "Needs improvement" }];
/** What is wrong with a list of grades, or nothing. The API checks the same. */
export function bandProblem(bands: Band[]) {
  const from = bands.map((b) => (String(b.from).trim() === "" ? NaN : Number(b.from)));
  if (bands.some((b) => !b.grade.trim())) return "Every row needs a grade";
  if (from.some((n) => !(n >= 0 && n <= 100))) return "Starting percentages go from 0 to 100";
  if (new Set(bands.map((b) => b.grade.trim())).size !== bands.length || new Set(from).size !== bands.length) return "Each grade and each starting percentage may be used once";
  if (!from.includes(0)) return "The lowest grade must start at 0";
  return undefined;
}
function ScaleModal({ record, onClose, onDone }: { record?: Scale; onClose: () => void; onDone: () => Promise<unknown> }) {
  const [bands, setBands] = useState<Band[]>(record?.bands ?? starter);
  const problem = bandProblem(bands);
  const [tried, setTried] = useState(false);
  const set = (i: number, part: Partial<Band>) => setBands(bands.map((b, k) => (k === i ? { ...b, ...part } : b)));
  return (
    <FormModal size="md" dirty={bands !== (record?.bands ?? starter)} title={record ? "Edit grade scale" : "Add grade scale"} description="A student gets the highest grade whose percentage they reach." groups={[{ fields: [{ name: "name", label: "Name", required: true }, { name: "isDefault", label: "Use for new examinations", kind: "switch" }] }]} schema={scaleSchema} record={record} submitLabel={record ? "Save changes" : "Add grade scale"} onClose={onClose}
      onSubmit={async (v) => { if (problem) { setTried(true); throw new Error(problem); } const body = { ...v, bands }; await (record ? api.patch(`/exams/grade-scales/${record.id}`, body) : api.post("/exams/grade-scales", body)); toast.success(record ? "Changes saved" : "Grade scale added"); await onDone(); }}>
      <section aria-label="Grades" className="space-y-2">
        <div className="grid grid-cols-[5rem_6rem_1fr_2rem] gap-2 text-xs font-medium text-secondary-foreground"><span>Grade</span><span>From %</span><span>Remark</span></div>
        {bands.map((b, i) => <div key={i} className="grid grid-cols-[5rem_6rem_1fr_2rem] gap-2"><Input aria-label={`Grade ${i + 1}`} value={b.grade} maxLength={20} onChange={(e) => set(i, { grade: e.target.value })} /><Input aria-label={`From percentage ${i + 1}`} {...nativeProps({ input: "number", min: 0, max: 100 })} value={b.from} onChange={(e) => set(i, { from: e.target.value })} /><Input aria-label={`Remark ${i + 1}`} value={b.remark ?? ""} maxLength={60} onChange={(e) => set(i, { remark: e.target.value })} /><Button type="button" size="icon-sm" variant="ghost" aria-label={`Remove grade ${i + 1}`} disabled={bands.length === 1} onClick={() => setBands(bands.filter((_, k) => k !== i))}><Trash2 /></Button></div>)}
        <Button type="button" size="sm" variant="outline" disabled={bands.length >= 20} onClick={() => setBands([...bands, { grade: "", from: "", remark: null }])}><Plus /> Add grade</Button>
        {tried && problem && <p role="alert" className="text-xs text-destructive">{problem}</p>}
      </section>
    </FormModal>
  );
}
function Scales() {
  const client = useQueryClient();
  const { can } = useSession();
  const [open, setOpen] = useState<"new" | { edit: Scale } | { remove: Scale }>();
  const { data, error, refetch } = useQuery({ queryKey: ["grid", "/exams/grade-scales", "all"], queryFn: async () => (await api.page<Scale>("/exams/grade-scales?pageSize=100")).rows });
  const done = () => client.invalidateQueries({ queryKey: ["grid", "/exams/grade-scales"] });
  const close = () => setOpen(undefined);
  const manage = can("exam.create");
  return (
    <Panel title="Grade scales" icon={Award} actions={manage && <Button size="sm" onClick={() => setOpen("new")}><Plus /> Add grade scale</Button>}>
      {error ? <ErrorState error={error} onRetry={() => void refetch()} /> : !data ? <div className="p-4"><FormSkeleton rows={2} /></div> : data.length === 0 ? <EmptyState title="No grade scale yet" description="A standard scale is added with the first examination." className="py-8" />
        : <ul className="divide-y">{data.map((s) => <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3.5 text-sm"><span className="min-w-0 flex-1 basis-72"><span className="flex items-center gap-2 font-semibold">{s.name}{s.isDefault && <StatusBadge status="default" label="Default" />}</span><span className="mt-2 flex flex-wrap gap-1.5">{[...s.bands].sort((a, b) => Number(b.from) - Number(a.from)).map((b) => <span key={b.grade} title={b.remark ?? undefined} className="inline-flex items-center gap-1.5 rounded-md bg-area/9 px-2 py-1 text-xs"><span className="font-semibold text-area">{b.grade}</span> from {b.from}%</span>)}</span></span>{manage && <span className="flex gap-1"><Button size="icon-sm" variant="ghost" aria-label={`Edit ${s.name}`} onClick={() => setOpen({ edit: s })}><Pencil /></Button><Button size="icon-sm" variant="ghost" aria-label={`Delete ${s.name}`} onClick={() => setOpen({ remove: s })}><Trash2 /></Button></span>}</li>)}</ul>}
      {open === "new" && <ScaleModal onClose={close} onDone={done} />}
      {typeof open === "object" && "edit" in open && <ScaleModal record={open.edit} onClose={close} onDone={done} />}
      {typeof open === "object" && "remove" in open && <ConfirmDialog open onOpenChange={(o) => !o && close()} destructive title={`Delete ${open.remove.name}?`} description="A scale that an examination uses cannot be deleted." confirmLabel="Delete" onConfirm={async () => { await api.delete(`/exams/grade-scales/${open.remove.id}`); await done(); }} />}
    </Panel>
  );
}
export const ExamSetupPage = () => <><PageHeader title="Exam settings" description="Types of examination and how percentages become grades" /><div className="space-y-6"><Scales /><ResourcePage resource={types} embedded /></div></>;
