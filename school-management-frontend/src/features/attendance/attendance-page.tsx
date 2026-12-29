"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, History, ListChecks, PencilLine, UserCheck, UserX } from "lucide-react";
import { useId, useMemo, useState } from "react";
import { toast } from "sonner";
import { z } from "zod";
import { CommonDataGrid } from "@/components/data-grid/common-data-grid";
import type { GridConfig, GridRow } from "@/components/data-grid/types";
import { FormSkeleton, LoadingButton } from "@/components/feedback/loaders";
import { EmptyState, ErrorState, StatusBadge } from "@/components/feedback/states";
import { FormModal, formSchema } from "@/components/forms/record-form";
import { PageHeader } from "@/components/layout/page";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Modal, ModalBody, ModalClose, ModalFooter } from "@/components/ui/modal";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Meter, Ring, share, Stat, StatRow } from "@/components/visual/figures";
import { PersonMark } from "@/components/visual/person";
import { asOptions } from "@/features/records/people-fields";
import { StatusPicker } from "@/features/records/status-picker";
import { choice, requiredText } from "@/features/resources/schemas";
import { api, messageOf } from "@/lib/api";
import { formatDate, formatDateTime, humanize, localToday } from "@/lib/format";
import { useSession } from "@/lib/session";
import { cn } from "@/lib/utils";
import { statusFill, StudentAttendanceSummary } from "./student-summary";

const statuses = ["present", "absent", "late", "half_day", "leave"] as const;
interface SectionRow { id: string; name: string; className: string; total: number; marked: number; absent: number }
interface Row { id: string; fullName: string; admissionNumber: string; rollNumber: string | null; attendanceId: string | null; status: string | null }
interface Correcting { id: string; name: string; date: string; status: string }

const correctionSchema = formSchema(z.object({ status: choice("the right status"), reason: requiredText("a reason", 500).min(3, "Give a reason") }));
function useRefresh() {
  const client = useQueryClient();
  return () => Promise.all([["attendance-day"], ["attendance-sections"], ["grid", "/attendance"], ["student-attendance"], ["attendance-corrections"]].map((queryKey) => client.invalidateQueries({ queryKey })));
}
function CorrectionModal({ target, onClose }: { target: Correcting; onClose: () => void }) {
  const refresh = useRefresh();
  return <FormModal title="Correct attendance" description={`${target.name}, ${formatDate(target.date)}. Saved as ${humanize(target.status).toLowerCase()}. The change and its reason stay on record.`} groups={[{ fields: [{ name: "status", label: "Correct status", kind: "select", options: asOptions(statuses.filter((s) => s !== target.status)), required: true }, { name: "reason", label: "Reason", kind: "multiline", required: true }] }]} schema={correctionSchema} submitLabel="Save correction" onClose={onClose} onSubmit={async (v) => { await api.post(`/attendance/${target.id}/corrections`, v); toast.success("Attendance corrected"); await refresh(); }} />;
}
function HistoryModal({ target, onClose }: { target: Correcting; onClose: () => void }) {
  const { data, error, refetch } = useQuery({ queryKey: ["attendance-corrections", target.id], queryFn: () => api.get<{ id: string; fromStatus: string; toStatus: string; reason: string; createdAt: string; user: { name: string } | null }[]>(`/attendance/${target.id}/corrections`) });
  return (
    <Modal size="sm" title={target.name} description={`${formatDate(target.date)}, ${humanize(target.status).toLowerCase()}`} onClose={onClose}>
      <ModalBody className="p-0">
        {error ? <ErrorState error={error} onRetry={() => void refetch()} /> : !data ? <div className="p-4"><FormSkeleton rows={2} /></div> : !data.length ? <EmptyState icon={History} title="Never corrected" description="The status is the one first saved." /> : <ol className="divide-y">{data.map((c) => <li key={c.id} className="space-y-1 px-4 py-3 text-sm"><p className="flex items-center gap-2"><StatusBadge status={c.fromStatus} /> to <StatusBadge status={c.toStatus} /></p><p>{c.reason}</p><p className="text-xs text-muted-foreground">{c.user?.name}, {formatDateTime(c.createdAt)}</p></li>)}</ol>}
      </ModalBody>
      <ModalFooter><ModalClose /></ModalFooter>
    </Modal>
  );
}
function DaySheet({ section, date, saved }: { section: SectionRow; date: string; saved: Row[] }) {
  const { can } = useSession();
  const refresh = useRefresh();
  const [marks, setMarks] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [correcting, setCorrecting] = useState<Correcting>();
  const open = saved.filter((r) => !r.status);
  const chosen = open.filter((r) => marks[r.id]);
  const save = async () => {
    setBusy(true);
    try {
      await api.put("/attendance/day", { sectionId: section.id, date, entries: chosen.map((r) => ({ studentId: r.id, status: marks[r.id] })) });
      toast.success("Attendance saved");
      await refresh();
    } catch (e) { toast.error(messageOf(e)); } finally { setBusy(false); }
  };
  if (!saved.length) return <EmptyState title="No students in this section on that day" />;
  return (
    <div className="erp-card rounded-xl">
      <div className="border-b px-4 py-3">
        <p className="mb-2 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-sm"><span className="font-semibold">{section.className} – {section.name}, {formatDate(date)}</span><span className="text-muted-foreground tabular-nums">{saved.length - open.length + chosen.length} of {saved.length} students done</span></p>
        <Meter value={share(saved.length - open.length + chosen.length, saved.length)} className="h-2" />
        <dl className="mt-2.5 flex flex-wrap gap-x-5 gap-y-1 text-xs">{statuses.map((s) => <div key={s} className="flex items-center gap-1.5"><span aria-hidden className={cn("size-2 rounded-full", statusFill[s])} /><dt className="text-muted-foreground">{humanize(s)}</dt><dd className="font-semibold tabular-nums">{saved.filter((r) => (r.status ?? marks[r.id]) === s).length}</dd></div>)}</dl>
      </div>
      <ul className="sheet-rows 2xl:grid 2xl:grid-cols-2">{saved.map((r) => (
        <li key={r.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b px-4 py-2 2xl:odd:border-r">
          <PersonMark name={r.fullName} />
          <span className="min-w-32 flex-1 text-sm"><span className="block font-medium">{r.fullName}</span><span className="text-xs text-muted-foreground">{[r.rollNumber && `Roll no. ${r.rollNumber}`, r.admissionNumber].filter(Boolean).join(" · ")}</span></span>
          {r.status ? <span className="flex items-center gap-2"><StatusBadge status={r.status} />{can("attendance.correct") && <Button size="sm" variant="ghost" aria-label={`Correct ${r.fullName}`} onClick={() => setCorrecting({ id: r.attendanceId!, name: r.fullName, date, status: r.status! })}><PencilLine /> Correct</Button>}</span>
            : <StatusPicker label={`Status of ${r.fullName}`} options={statuses} value={marks[r.id] ?? null} onChange={(status) => setMarks((m) => ({ ...m, [r.id]: status }))} />}
        </li>
      ))}</ul>
      {open.length > 0 && <div className="sticky bottom-0 flex flex-wrap items-center justify-between gap-2 rounded-b-xl bg-card/95 px-4 py-3 shadow-[0_-8px_16px_-12px_rgba(22,33,77,0.25)] backdrop-blur"><Button size="sm" variant="outline" onClick={() => setMarks((m) => Object.fromEntries(open.map((r) => [r.id, m[r.id] ?? "present"])))}>Mark the rest present</Button><span className="flex items-center gap-3 text-sm text-muted-foreground">{chosen.length} of {open.length} chosen<LoadingButton size="sm" loading={busy} disabled={!chosen.length} onClick={() => void save()}>Save attendance</LoadingButton></span></div>}
      {correcting && <CorrectionModal target={correcting} onClose={() => setCorrecting(undefined)} />}
    </div>
  );
}
function MarkTab() {
  const id = useId();
  const [date, setDate] = useState(localToday);
  const [sectionId, setSectionId] = useState<string>();
  const sections = useQuery({ queryKey: ["attendance-sections", date], enabled: Boolean(date), queryFn: () => api.get<{ sections: SectionRow[] }>(`/attendance/sections?date=${date}`), staleTime: 0 });
  const day = useQuery({ queryKey: ["attendance-day", sectionId, date], enabled: Boolean(sectionId && date), queryFn: () => api.get<{ rows: Row[] }>(`/attendance/day?sectionId=${sectionId}&date=${date}`), staleTime: 0, refetchOnReconnect: false });
  const section = sections.data?.sections.find((s) => s.id === sectionId);
  const error = sections.error ?? day.error;
  const withStudents = (sections.data?.sections ?? []).filter((s) => s.total > 0);
  const complete = withStudents.filter((s) => s.marked >= s.total).length;
  const count = (key: "total" | "marked" | "absent") => withStudents.reduce((n, s) => n + Number(s[key]), 0);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-44 space-y-1.5"><Label htmlFor={id} className="text-xs">Date</Label><Input id={id} type="date" max={localToday()} value={date} onChange={(e) => setDate(e.target.value)} /></div>
        {section && <><Button size="sm" variant="ghost" onClick={() => setSectionId(undefined)}><ChevronLeft /> All sections</Button><p className="pb-1.5 text-sm font-semibold">{section.className} – {section.name}</p></>}
      </div>
      {error ? <ErrorState error={error} onRetry={() => { void sections.refetch(); if (sectionId) void day.refetch(); }} /> : !sections.data ? <FormSkeleton rows={4} /> : section ? (!day.data ? <FormSkeleton rows={5} /> : <DaySheet key={`${sectionId}-${date}-${day.dataUpdatedAt}`} section={section} date={date} saved={day.data.rows} />)
        : sections.data.sections.length === 0 ? <EmptyState title="No sections to mark" description="Sections appear once you are assigned to them for the current session." /> : (
          <>
          <StatRow label="Attendance of the day" className="lg:grid-cols-3">
            <Stat label="Sections done" value={`${complete} of ${withStudents.length}`} meter={share(complete, withStudents.length)} icon={ListChecks} />
            <Stat label="Students marked" value={`${count("marked")} of ${count("total")}`} meter={share(count("marked"), count("total"))} icon={UserCheck} />
            <Stat label="Students absent" value={String(count("absent"))} hint={count("marked") ? `${Math.round(share(count("absent"), count("marked")))}% of those marked` : "Nobody is marked yet"} icon={UserX} />
          </StatRow>
          <ul className="stagger grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">{sections.data.sections.map((s) => (
            <li key={s.id}><button type="button" onClick={() => setSectionId(s.id)} className="erp-card-interactive flex w-full items-center gap-3.5 rounded-xl p-3.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <Ring size={50} stroke={5} value={share(s.marked, s.total)} tone={s.total > 0 && s.marked === s.total ? "good" : "area"}><span className="text-xs font-semibold tabular-nums">{s.total ? `${Math.round(share(s.marked, s.total))}%` : "–"}</span></Ring>
              <span className="min-w-0 flex-1 space-y-1"><span className="flex w-full flex-wrap items-center justify-between gap-x-2 gap-y-1 text-sm font-semibold">{s.className} – {s.name}{s.total === 0 ? <StatusBadge status="none" label="No students" /> : s.marked === s.total ? <StatusBadge status="completed" label="Marked" /> : <StatusBadge status="pending" label={s.marked ? "Partly marked" : "Not marked"} />}</span>
              <span className="text-xs text-muted-foreground">{s.marked ? `${s.marked} of ${s.total} marked, ${s.absent} absent` : `${s.total} students`}</span></span>
            </button></li>
          ))}</ul>
          </>
        )}
    </div>
  );
}
function RecordsTab() {
  const [open, setOpen] = useState<{ kind: "correct" | "history"; target: Correcting }>();
  const config = useMemo<GridConfig<GridRow>>(() => {
    const show = (kind: "correct" | "history") => (r: GridRow) => setOpen({ kind, target: { id: r.id, name: String(r.fullName), date: String(r.date), status: String(r.status) } });
    return {
      module: "attendance", title: "Student attendance", endpoint: "/attendance", defaultSort: "date:desc,fullName:asc", empty: { title: "No attendance recorded yet" }, onRowOpen: show("history"),
      columns: [{ key: "fullName", header: "Student", type: "text", width: 210, pinned: "start", mark: "person" }, { key: "date", header: "Date", type: "date", width: 130 }, { key: "status", header: "Status", type: "enum", width: 120, options: asOptions(statuses), render: (r) => <StatusBadge status={String(r.status)} /> }, { key: "className", header: "Class", type: "text", width: 120 }, { key: "sectionName", header: "Section", type: "text", width: 100 }, { key: "admissionNumber", header: "Admission no.", type: "text", width: 140 }, { key: "note", header: "Note", type: "text", width: 200, hidden: true }],
      rowActions: [{ label: "Correct", icon: PencilLine, permission: "attendance.correct", onSelect: show("correct") }, { label: "History", icon: History, onSelect: show("history") }],
    };
  }, []);
  return <><CommonDataGrid config={config} />{open && (open.kind === "correct" ? <CorrectionModal target={open.target} onClose={() => setOpen(undefined)} /> : <HistoryModal target={open.target} onClose={() => setOpen(undefined)} />)}</>;
}
function PortalAttendance() {
  const { data, error, refetch } = useQuery({ queryKey: ["grid", "/students", "own"], queryFn: async () => (await api.page<{ id: string; fullName: string }>("/students?pageSize=100")).rows });
  if (error) return <ErrorState error={error} onRetry={() => void refetch()} />;
  if (!data) return <FormSkeleton rows={4} />;
  if (!data.length) return <EmptyState title="No student is linked to your account" description="Ask the school office to link your child." />;
  return <div className="space-y-4">{data.map((s) => <StudentAttendanceSummary key={s.id} studentId={s.id} title={s.fullName} />)}</div>;
}
export function AttendancePage() {
  const { can, user } = useSession();
  const portal = user.userType === "parent" || user.userType === "student";
  return (
    <>
      <PageHeader title="Attendance" description={portal ? "The current session" : "Daily attendance of students"} />
      {portal ? <PortalAttendance /> : <Tabs defaultValue={can("attendance.mark") ? "mark" : "records"}><TabsList>{can("attendance.mark") && <TabsTrigger value="mark">Mark a day</TabsTrigger>}<TabsTrigger value="records">Records</TabsTrigger></TabsList><TabsContent value="mark"><MarkTab /></TabsContent><TabsContent value="records"><RecordsTab /></TabsContent></Tabs>}
    </>
  );
}
