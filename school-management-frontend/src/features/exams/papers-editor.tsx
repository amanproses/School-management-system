"use client";
import { useQuery } from "@tanstack/react-query";
import { CalendarRange } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { FormSkeleton, LoadingButton } from "@/components/feedback/loaders";
import { EmptyState, ErrorState } from "@/components/feedback/states";
import { nativeProps } from "@/components/forms/fields";
import { useOptions } from "@/components/forms/record-form";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Panel } from "@/features/records/panels";
import { Pick } from "@/components/forms/pick";
import { api, messageOf } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";

export interface Paper { id: string; classId: string; subjectId: string; date: string; startsAt: string; endsAt: string; roomId: string | null; maxMarks: string; passMarks: string; subject: { name: string }; room: { name: string } | null }
interface Row { on: boolean; date: string; startsAt: string; endsAt: string; roomId: string; maxMarks: string; passMarks: string }
const nextDay = (date: string) => { const d = new Date(`${date}T00:00:00Z`); do d.setUTCDate(d.getUTCDate() + 1); while (d.getUTCDay() === 0); return d.toISOString().slice(0, 10); };
const isMark = (v: string) => /^\d{1,4}(\.\d{1,2})?$/.test(v);
/** The same rules as the API, with the subject named, because one message serves the whole list. */
export function paperProblem(r: { name: string; date: string; startsAt: string; endsAt: string; maxMarks: string; passMarks: string }, exam: { startsOn: string; endsOn: string }) {
  if (!r.date || !r.startsAt || !r.endsAt || !r.maxMarks || !r.passMarks) return `Fill in the date, times and marks for ${r.name}`;
  if (r.date < exam.startsOn || r.date > exam.endsOn) return `${r.name}: choose a date from ${formatDate(exam.startsOn)} to ${formatDate(exam.endsOn)}`;
  if (r.endsAt <= r.startsAt) return `${r.name}: the end must be after the start`;
  if (!isMark(r.maxMarks) || Number(r.maxMarks) <= 0) return `${r.name}: enter a maximum from 0.01 to 9999.99`;
  if (!isMark(r.passMarks) || Number(r.passMarks) > Number(r.maxMarks)) return `${r.name}: marks to pass must be from 0 to ${Number(r.maxMarks)}`;
  return undefined;
}
const plain = (v: string) => String(Number(v));

/** Papers of one class. Each subject of the class is one row. */
export function PapersEditor({ exam, classId, className, papers, onClose, onSaved }: { exam: { id: string; startsOn: string; endsOn: string; status: string }; classId: string; className: string; papers: Paper[]; onClose: () => void; onSaved: () => Promise<unknown> }) {
  const subjects = useQuery({ queryKey: ["class-subjects", classId], queryFn: () => api.get<{ subjectId: string; subject: { name: string } }[]>(`/academics/classes/${classId}/subjects`) });
  const rooms = useOptions({ endpoint: "/academics/rooms" });
  const [changes, setChanges] = useState<Record<string, Partial<Row>>>({});
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  if (subjects.error) return <ErrorState error={subjects.error} onRetry={() => void subjects.refetch()} />;
  if (!subjects.data) return <FormSkeleton rows={5} />;
  const fixed = exam.status !== "draft";
  const list = subjects.data.map(({ subjectId, subject }) => {
    const p = papers.find((x) => x.subjectId === subjectId);
    const saved: Row = p ? { on: true, date: p.date, startsAt: p.startsAt.slice(0, 5), endsAt: p.endsAt.slice(0, 5), roomId: p.roomId ?? "", maxMarks: plain(p.maxMarks), passMarks: plain(p.passMarks) } : { on: !papers.length, date: "", startsAt: "09:00", endsAt: "12:00", roomId: "", maxMarks: "100", passMarks: "33" };
    return { subjectId, name: subject.name, ...saved, ...changes[subjectId] };
  }).filter((r) => !fixed || papers.some((p) => p.subjectId === r.subjectId));
  const set = (id: string, change: Partial<Row>) => setChanges((c) => ({ ...c, [id]: { ...c[id], ...change } }));
  const on = list.filter((r) => r.on);
  // One paper a day from the first day, leaving out Sundays, with the times and marks of the first row.
  const spread = () => {
    let date = exam.startsOn;
    const first = on[0]!;
    const next: Record<string, Partial<Row>> = { ...changes };
    for (const r of on) { next[r.subjectId] = { ...next[r.subjectId], date, startsAt: first.startsAt, endsAt: first.endsAt, ...(fixed ? {} : { maxMarks: first.maxMarks, passMarks: first.passMarks }) }; date = nextDay(date); }
    setChanges(next);
  };
  const save = async () => {
    const wrong = on.map((r) => paperProblem(r, exam)).find(Boolean);
    if (wrong) { setProblem(wrong); return; }
    setBusy(true);
    setProblem(undefined);
    try {
      await api.put(`/exams/${exam.id}/papers`, { classId, papers: on.map((r) => ({ subjectId: r.subjectId, date: r.date, startsAt: r.startsAt, endsAt: r.endsAt, roomId: r.roomId || null, maxMarks: r.maxMarks, passMarks: r.passMarks })) });
      toast.success("Papers saved");
      await onSaved();
      onClose();
    } catch (e) { setProblem(messageOf(e)); } finally { setBusy(false); }
  };
  const field = (r: (typeof list)[number], key: "date" | "startsAt" | "endsAt" | "maxMarks" | "passMarks", label: string, disabled = false) => <label className="space-y-1 text-xs font-medium text-secondary-foreground"><span>{label}</span><Input {...nativeProps(key === "date" ? { input: "date", min: exam.startsOn, max: exam.endsOn } : key === "maxMarks" ? { input: "number", min: 0.01, max: 9999.99 } : key === "passMarks" ? { input: "number", min: 0, max: Number(r.maxMarks) || undefined } : { input: "time", min: key === "endsAt" ? r.startsAt : undefined })} aria-label={`${label}, ${r.name}`} value={r[key]} disabled={disabled} onChange={(e) => set(r.subjectId, { [key]: e.target.value })} /></label>;
  return (
    <Panel title={`Papers for ${className}`} actions={on.length > 1 && <Button size="sm" variant="outline" onClick={spread}><CalendarRange /> One paper a day</Button>}>
      {list.length === 0 ? <EmptyState title="This class has no subjects" description="Add subjects to the class first." className="py-8" /> : <ul className="divide-y">{list.map((r) => (
        <li key={r.subjectId} className={cn("space-y-2.5 px-4 py-3 transition-colors", r.on && "bg-area/4")}>
          <label className="flex w-fit items-center gap-2 text-sm font-semibold"><Checkbox checked={r.on} disabled={fixed} onCheckedChange={(v) => set(r.subjectId, { on: Boolean(v) })} />{r.name}</label>
          {r.on && <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">{field(r, "date", "Date")}{field(r, "startsAt", "Starts")}{field(r, "endsAt", "Ends")}{field(r, "maxMarks", "Maximum", fixed)}{field(r, "passMarks", "To pass", fixed)}<div className="space-y-1 text-xs font-medium text-secondary-foreground"><span>Room</span><Pick hideLabel label={`Room, ${r.name}`} value={r.roomId || "none"} options={[{ value: "none", label: "None" }, ...(rooms.data ?? [])]} onChange={(v) => set(r.subjectId, { roomId: v === "none" ? "" : v })} /></div></div>}
        </li>))}</ul>}
      {problem && <p role="alert" className="border-t px-4 py-2 text-sm text-destructive">{problem}</p>}
      <div className="flex justify-end gap-2 border-t px-4 py-3"><Button size="sm" variant="outline" onClick={onClose}>Cancel</Button><LoadingButton size="sm" loading={busy} disabled={!list.length} onClick={() => void save()}>Save papers</LoadingButton></div>
    </Panel>
  );
}
