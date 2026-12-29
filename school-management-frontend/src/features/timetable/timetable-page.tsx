"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { z } from "zod";
import { ConfirmDialog } from "@/components/feedback/confirm-dialog";
import { FormSkeleton } from "@/components/feedback/loaders";
import { EmptyState, ErrorState, StatusBadge } from "@/components/feedback/states";
import { Pick } from "@/components/forms/pick";
import { FormModal, formSchema, useOptions, type Values } from "@/components/forms/record-form";
import type { GridRow } from "@/components/data-grid/types";
import { PageHeader } from "@/components/layout/page";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { tintOf } from "@/components/visual/person";
import { sectionLabel, teacherLookup } from "@/features/records/people-fields";
import { ResourcePage, type Resource } from "@/features/resources/resource-page";
import { choice, optionalChoice, requiredText, requiredTime } from "@/features/resources/schemas";
import { api } from "@/lib/api";
import { useSession } from "@/lib/session";
import { cn } from "@/lib/utils";

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
interface Period { id: string; name: string; startsAt: string; endsAt: string; isBreak: boolean }
interface Lesson { id: string; dayOfWeek: number; periodId: string; subjectId: string; employeeId: string; roomId: string | null; section: { name: string; class: { name: string } }; subject: { name: string }; employee: { fullName: string } | null; room: { name: string } | null }
interface Week { session: { id: string; name: string } | null; periods: Period[]; entries: Lesson[] }
type Kind = "section" | "teacher" | "room";
interface View { kind: Kind; id: string; label: string }
interface Slot { day: number; period: Period; lesson?: Lesson }
const clock = (t: string) => t.slice(0, 5);

const periods: Resource<GridRow> = {
  key: "timetable-periods", title: "Periods", singular: "Period", description: "The school day, the same for every class", endpoint: "/timetable/periods", manage: "timetable.manage", defaultSort: "startsAt:asc", emptyHint: "Add the first period of the day, for example 08:00 to 08:45.",
  columns: [{ key: "name", header: "Name", type: "text", width: 200, pinned: "start" }, { key: "startsAt", header: "Starts", type: "text", width: 110, render: (r) => clock(String(r.startsAt)) }, { key: "endsAt", header: "Ends", type: "text", width: 110, render: (r) => clock(String(r.endsAt)) }, { key: "isBreak", header: "Break", type: "boolean", width: 100 }],
  fields: [{ name: "name", label: "Name", required: true }, { name: "startsAt", label: "Starts", kind: "time", required: true }, { name: "endsAt", label: "Ends", kind: "time", required: true }, { name: "isBreak", label: "This is a break", kind: "switch", hint: "No lessons are planned in a break." }],
  schema: formSchema(z.object({ name: requiredText("a name", 60), startsAt: requiredTime, endsAt: requiredTime, isBreak: z.boolean() }).refine((v) => v.endsAt.slice(0, 5) > v.startsAt.slice(0, 5), { path: ["endsAt"], message: "Must be after the start" })), defaults: {},
};
const lessonSchema = formSchema(z.object({ subjectId: choice("a subject"), employeeId: optionalChoice, roomId: optionalChoice }));

function LessonModal({ slot, view, classId, sessionId, onClose }: { slot: Slot; view: View; classId: string; sessionId: string; onClose: () => void }) {
  const client = useQueryClient();
  const [removing, setRemoving] = useState(false);
  const subjects = useQuery({ queryKey: ["class-subjects", classId], queryFn: () => api.get<{ subjectId: string; subject: { name: string } }[]>(`/academics/classes/${classId}/subjects`) });
  const refresh = () => client.invalidateQueries({ queryKey: ["timetable"] });
  const { lesson } = slot;
  const where = `${view.label}, ${DAYS[slot.day - 1]}, ${slot.period.name}`;
  if (removing && lesson) return <ConfirmDialog open onOpenChange={(o) => !o && setRemoving(false)} destructive title="Remove this lesson?" description={`${lesson.subject.name}. ${where}.`} confirmLabel="Remove" onConfirm={async () => { await api.delete(`/timetable/entries/${lesson.id}`); await refresh(); onClose(); }} />;
  return (
    <FormModal title={lesson ? "Edit lesson" : "Add lesson"} description={where} schema={lessonSchema} submitLabel={lesson ? "Save changes" : "Add lesson"} onClose={onClose} defaults={{ subjectId: lesson?.subjectId, employeeId: lesson?.employeeId, roomId: lesson?.roomId }}
      groups={[{ fields: [{ name: "subjectId", label: "Subject", kind: "select", options: (subjects.data ?? []).map((s) => ({ value: s.subjectId, label: s.subject.name })), required: true, hint: subjects.data?.length === 0 ? "Add subjects to this class first" : undefined }, { name: "employeeId", label: "Teacher", lookup: teacherLookup, chosenLabel: lesson?.employee?.fullName, hint: "Leave empty to use the teacher assigned to the subject" }, { name: "roomId", label: "Room", source: { endpoint: "/academics/rooms" } }] }]}
      onSubmit={async (v) => { if (lesson) await api.patch(`/timetable/entries/${lesson.id}`, v); else await api.post("/timetable/entries", { ...v, sessionId, sectionId: view.id, dayOfWeek: slot.day, periodId: slot.period.id }); toast.success("Timetable saved"); await refresh(); }}>
      {lesson && <Button type="button" variant="destructive" size="sm" onClick={() => setRemoving(true)}>Remove lesson</Button>}
    </FormModal>
  );
}
function WeekGrid({ week, view, onEdit }: { week: Week; view: View; onEdit?: (slot: Slot) => void }) {
  const last = Math.max(onEdit ? 6 : 5, ...week.entries.map((e) => e.dayOfWeek));
  const days = DAYS.slice(0, last);
  const today = ((new Date().getDay() + 6) % 7) + 1;
  const [day, setDay] = useState(() => Math.min(today, last));
  const find = (d: number, p: Period) => week.entries.find((e) => e.dayOfWeek === d && e.periodId === p.id);
  const cell = (d: number, period: Period, compact: boolean) => {
    const lesson = find(d, period);
    const details = lesson && [view.kind !== "section" && `${lesson.section.class.name} – ${lesson.section.name}`, view.kind !== "teacher" && lesson.employee?.fullName, view.kind !== "room" && lesson.room?.name].filter(Boolean).join(", ");
    // The same subject has the same colour all week, so its pattern is easy to see.
    const body = lesson && <span data-area={tintOf(lesson.subject.name)} className="block h-full rounded-lg border-l-3 border-area bg-area/10 px-2.5 py-1.5 transition-colors group-hover/lesson:bg-area/18"><span className="block text-[13px] leading-snug font-semibold">{lesson.subject.name}</span><span className="mt-0.5 block text-xs text-muted-foreground">{details}</span></span>;
    if (!onEdit) return body ?? <span className="text-xs text-muted-foreground">{compact ? "Free" : ""}</span>;
    return <button type="button" aria-label={`${lesson ? `Edit ${lesson.subject.name}` : "Add lesson"}, ${DAYS[d - 1]}, ${period.name}`} onClick={() => onEdit({ day: d, period, lesson })} className={cn("group/lesson h-full w-full rounded-lg text-left outline-none focus-visible:ring-2 focus-visible:ring-ring", !lesson && "flex min-h-12 items-center justify-center border border-dashed border-transparent text-muted-foreground transition-colors hover:border-area/50 hover:bg-area/7 hover:text-area")}>{body ?? <Plus aria-hidden className="size-3.5" />}</button>;
  };
  const time = (p: Period) => <span className="text-xs whitespace-nowrap text-muted-foreground tabular-nums">{clock(p.startsAt)} to {clock(p.endsAt)}</span>;
  return (
    <>
      <div className="erp-card hidden overflow-x-auto rounded-xl md:block">
        <table className="w-full min-w-[46rem] table-fixed border-collapse text-left">
          <thead><tr className="border-b bg-area/7 text-[13px] font-semibold"><th scope="col" className="w-32 px-3 py-2.5">Period</th>{days.map((d, i) => <th key={d} scope="col" aria-current={i + 1 === today ? "date" : undefined} className={cn("border-l px-3 py-2.5", i + 1 === today && "bg-area text-area-contrast")}>{d}</th>)}</tr></thead>
          <tbody>{week.periods.map((p) => <tr key={p.id} className="border-b align-top last:border-0"><th scope="row" className="px-3 py-2.5 text-sm font-semibold">{p.name}<br />{time(p)}</th>{p.isBreak ? <td colSpan={days.length} className="border-l bg-[repeating-linear-gradient(135deg,var(--muted)_0_6px,transparent_6px_12px)] px-3 py-2 text-center align-middle text-xs font-medium text-muted-foreground">{p.name}</td> : days.map((d, i) => <td key={d} className={cn("h-px border-l p-1", i + 1 === today && "bg-area/4")}>{cell(i + 1, p, false)}</td>)}</tr>)}</tbody>
        </table>
      </div>
      <div className="space-y-3 md:hidden">
        <Pick label="Day" value={String(day)} options={days.map((d, i) => ({ value: String(i + 1), label: d }))} onChange={(v) => setDay(Number(v))} />
        <ul className="erp-card divide-y rounded-xl">{week.periods.map((p) => <li key={p.id} className="flex items-start gap-3 px-3 py-2"><span className="w-28 shrink-0 text-sm font-medium">{p.name}<br />{time(p)}</span><div className="min-w-0 flex-1">{p.isBreak ? <StatusBadge status="break" label="Break" /> : cell(day, p, true)}</div></li>)}</ul>
      </div>
    </>
  );
}
function WeekTab() {
  const { can, user } = useSession();
  const staff = user.userType === "staff";
  const mine = useQuery({ queryKey: ["timetable", "mine"], queryFn: () => api.get<View[]>("/timetable/mine") });
  const kinds = [...(mine.data?.length ? [{ value: "mine", label: staff ? "My timetable" : "Classes" }] : []), ...(staff && can("academic.view") ? [{ value: "section", label: "Section" }, { value: "room", label: "Room" }] : []), ...(staff && can("teacher.view") ? [{ value: "teacher", label: "Teacher" }] : [])];
  const [chosenKind, setKind] = useState("");
  const [chosenId, setId] = useState("");
  const kind = chosenKind || (kinds[0]?.value ?? "");
  const sections = useOptions(kind === "section" ? { endpoint: "/academics/sections", label: sectionLabel } : undefined);
  const rooms = useOptions(kind === "room" ? { endpoint: "/academics/rooms" } : undefined);
  const teachers = useOptions(kind === "teacher" ? { endpoint: teacherLookup.endpoint, label: teacherLookup.label } : undefined);
  const list: { value: string; label: string; row?: Values }[] = kind === "mine" ? (mine.data ?? []).map((v, i) => ({ value: String(i), label: v.label })) : ((kind === "section" ? sections : kind === "room" ? rooms : teachers).data ?? []);
  const item = list.find((o) => o.value === chosenId) ?? (kind === "mine" || list.length === 1 ? list[0] : undefined);
  const view: View | undefined = !item ? undefined : kind === "mine" ? mine.data![Number(item.value)] : { kind: kind as Kind, id: item.value, label: item.label };
  const param = view && { section: "sectionId", teacher: "employeeId", room: "roomId" }[view.kind];
  const week = useQuery({ queryKey: ["timetable", "week", param, view?.id], enabled: Boolean(view), queryFn: () => api.get<Week>(`/timetable/week?${param}=${view!.id}`) });
  const [slot, setSlot] = useState<Slot>();
  const classId = item?.row?.classId as string | undefined;
  const error = mine.error ?? week.error ?? sections.error ?? rooms.error ?? teachers.error;
  if (error) return <ErrorState error={error} onRetry={() => { void mine.refetch(); void week.refetch(); }} />;
  if (!mine.data) return <FormSkeleton rows={5} />;
  if (!kinds.length) return <EmptyState title="No timetable to show" description="It appears once a class is assigned." />;
  return (
    <div className="space-y-3">
      {(kinds.length > 1 || list.length > 1) && <div className="erp-card grid max-w-xl gap-3 rounded-xl p-3 sm:grid-cols-2">{kinds.length > 1 && <Pick label="Show" value={kind} options={kinds} onChange={(v) => { setKind(v); setId(""); }} />}{(kind !== "mine" || list.length > 1) && <Pick label={kind === "mine" ? "Child" : kinds.find((k) => k.value === kind)!.label} value={item?.value ?? ""} options={list} onChange={setId} />}</div>}
      {!view ? <EmptyState title={`Choose a ${kind}`} description="Its week is shown here." /> : !week.data ? <FormSkeleton rows={6} /> : !week.data.session ? <EmptyState title="No current session" description="Set the current session under Sessions first." /> : !week.data.periods.length ? <EmptyState title="No periods yet" description={can("timetable.manage") ? "Add the periods of the school day first." : "The school has not published a timetable yet."} />
        : <WeekGrid key={view.id} week={week.data} view={view} onEdit={kind === "section" && classId && can("timetable.manage") ? setSlot : undefined} />}
      {slot && view && classId && week.data?.session && <LessonModal slot={slot} view={view} classId={classId} sessionId={week.data.session.id} onClose={() => setSlot(undefined)} />}
    </div>
  );
}
export function TimetablePage() {
  const { can } = useSession();
  return (
    <>
      <PageHeader title="Timetable" description="Lessons of the current session" />
      {can("timetable.manage") ? <Tabs defaultValue="week"><TabsList><TabsTrigger value="week">Week</TabsTrigger><TabsTrigger value="periods">Periods</TabsTrigger></TabsList><TabsContent value="week"><WeekTab /></TabsContent><TabsContent value="periods"><ResourcePage resource={periods} embedded /></TabsContent></Tabs> : <WeekTab />}
    </>
  );
}
