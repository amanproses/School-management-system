"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BookOpen, CalendarCheck } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import type { GridRow, RowAction } from "@/components/data-grid/types";
import { FormSkeleton, LoadingButton } from "@/components/feedback/loaders";
import { EmptyState, ErrorState } from "@/components/feedback/states";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ResourcePage } from "@/features/resources/resource-page";
import { api, messageOf } from "@/lib/api";
import * as resources from "./resources";

interface Embeddable { embedded?: boolean }
const refresh = (client: ReturnType<typeof useQueryClient>) => Promise.all([client.invalidateQueries({ queryKey: ["grid"] }), client.invalidateQueries({ queryKey: ["onboarding"] })]);

export function SessionsPage({ embedded }: Embeddable) {
  const client = useQueryClient();
  const actions = useMemo<RowAction<GridRow>[]>(() => [{
    label: "Make current", icon: CalendarCheck, permission: "academic.manage", visible: (r) => !r.isCurrent && r.status !== "closed",
    onSelect: (r) => void api.put(`/academics/sessions/${r.id}/current`).then(() => { toast.success(`${String(r.name)} is now the current session`); return refresh(client); }).catch((e: unknown) => toast.error(messageOf(e))),
  }], [client]);
  return <ResourcePage resource={resources.sessions} extraActions={actions} embedded={embedded} />;
}
interface ClassSubject { subjectId: string; isElective: boolean }
function SubjectsDialog({ row, onClose }: { row: GridRow; onClose: () => void }) {
  const all = useQuery({ queryKey: ["grid", "/academics/subjects", "all"], queryFn: () => api.page<GridRow & { name: string; code: string; isActive: boolean }>("/academics/subjects?pageSize=100") });
  const assigned = useQuery({ queryKey: ["class-subjects", row.id], queryFn: () => api.get<ClassSubject[]>(`/academics/classes/${row.id}/subjects`), staleTime: 0, gcTime: 0 });
  const error = all.error ?? assigned.error;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader><DialogTitle>Subjects for {String(row.name)}</DialogTitle><DialogDescription>Mark a subject as elective when only some students take it.</DialogDescription></DialogHeader>
        {error ? <ErrorState error={error} onRetry={() => { void all.refetch(); void assigned.refetch(); }} /> : all.data && assigned.data
          ? <SubjectPicker classId={row.id} subjects={all.data.rows.filter((s) => s.isActive || assigned.data.some((a) => a.subjectId === s.id))} assigned={assigned.data} onClose={onClose} /> : <FormSkeleton />}
      </DialogContent>
    </Dialog>
  );
}
function SubjectPicker({ classId, subjects, assigned, onClose }: { classId: string; subjects: { id: string; name: string; code: string }[]; assigned: ClassSubject[]; onClose: () => void }) {
  const client = useQueryClient();
  const [chosen, setChosen] = useState(() => new Map(assigned.map((a) => [a.subjectId, a.isElective])));
  const [busy, setBusy] = useState(false);
  const change = (id: string, elective: boolean | null) => setChosen((m) => { const next = new Map(m); if (elective === null) next.delete(id); else next.set(id, elective); return next; });
  const save = async () => {
    setBusy(true);
    try {
      await api.put(`/academics/classes/${classId}/subjects`, { subjects: [...chosen].map(([subjectId, isElective]) => ({ subjectId, isElective })) });
      toast.success("Subjects saved");
      await refresh(client);
      onClose();
    } catch (e) {
      toast.error(messageOf(e));
    } finally {
      setBusy(false);
    }
  };
  if (!subjects.length) return <EmptyState title="No subjects yet" description="Add subjects first, then assign them here." />;
  return (
    <>
      <ul className="max-h-80 divide-y overflow-y-auto rounded-md border">
        {subjects.map((s) => (
          <li key={s.id} className="flex items-center justify-between gap-3 px-3 py-2">
            <label className="flex min-w-0 items-center gap-2.5"><Checkbox checked={chosen.has(s.id)} onCheckedChange={(on) => change(s.id, on ? false : null)} /><span className="truncate">{s.name} <span className="text-muted-foreground">{s.code}</span></span></label>
            {chosen.has(s.id) && <label className="flex items-center gap-2 text-xs"><Checkbox aria-label={`${s.name} is elective`} checked={chosen.get(s.id)} onCheckedChange={(on) => change(s.id, on)} /> Elective</label>}
          </li>
        ))}
      </ul>
      <DialogFooter><Button variant="outline" onClick={onClose}>Cancel</Button><LoadingButton loading={busy} onClick={() => void save()}>Save subjects</LoadingButton></DialogFooter>
    </>
  );
}
export function ClassesPage({ embedded }: Embeddable) {
  const [row, setRow] = useState<GridRow>();
  const actions = useMemo<RowAction<GridRow>[]>(() => [{ label: "Assign subjects", icon: BookOpen, permission: "academic.manage", onSelect: setRow }], []);
  return <ResourcePage resource={resources.classes} extraActions={actions} embedded={embedded}>{row && <SubjectsDialog row={row} onClose={() => setRow(undefined)} />}</ResourcePage>;
}
export const SectionsPage = (p: Embeddable) => <ResourcePage resource={resources.sections} {...p} />;
export const SubjectsPage = (p: Embeddable) => <ResourcePage resource={resources.subjects} {...p} />;
export const DepartmentsPage = (p: Embeddable) => <ResourcePage resource={resources.departments} {...p} />;
export const DesignationsPage = (p: Embeddable) => <ResourcePage resource={resources.designations} {...p} />;
export const RoomsPage = (p: Embeddable) => <ResourcePage resource={resources.rooms} {...p} />;
export const FeeCategoriesPage = (p: Embeddable) => <ResourcePage resource={resources.feeCategories} {...p} />;
