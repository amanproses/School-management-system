"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/feedback/confirm-dialog";
import { FormSkeleton } from "@/components/feedback/loaders";
import { EmptyState, ErrorState } from "@/components/feedback/states";
import type { Option } from "@/components/forms/fields";
import { useOptions } from "@/components/forms/record-form";
import { PageHeader } from "@/components/layout/page";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { sectionLabel } from "@/features/records/people-fields";
import { api } from "@/lib/api";

interface Row { id: string; fullName: string; admissionNumber: string; rollNumber: string | null }
type Action = "promote" | "repeat" | "graduate" | "skip";
const actionOptions: Option[] = [{ value: "promote", label: "Promote" }, { value: "repeat", label: "Repeat the year" }, { value: "graduate", label: "Graduate" }, { value: "skip", label: "Leave for now" }];
function Pick({ label, value, options, onChange, hideLabel }: { label: string; value: string; options: Option[]; onChange: (v: string) => void; hideLabel?: boolean }) {
  const id = useId();
  return <div className="min-w-0 space-y-1.5">{!hideLabel && <Label htmlFor={id} className="text-xs font-medium text-secondary-foreground">{label}</Label>}<Select items={options} value={value || null} onValueChange={(v) => onChange(v ?? "")}><SelectTrigger id={id} aria-label={hideLabel ? label : undefined} className="w-full"><SelectValue placeholder="Select" /></SelectTrigger><SelectContent>{options.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}</SelectContent></Select></div>;
}
async function everyone(sectionId: string, sessionId: string, labels: { className: string; sectionName: string; sessionName: string }) {
  const filter = JSON.stringify({ op: "and", conditions: [...Object.entries(labels).map(([field, value]) => ({ field, operator: "equals", value })), { field: "status", operator: "in", value: ["active"] }] });
  const rows: (Row & { sectionId: string; sessionId: string })[] = [];
  for (let page = 1; ; page++) {
    const res = await api.page<(typeof rows)[number]>(`/students?pageSize=100&page=${page}&sort=fullName:asc&filter=${encodeURIComponent(filter)}`);
    rows.push(...res.rows);
    if (page * 100 >= res.meta.total) return rows.filter((r) => r.sectionId === sectionId && r.sessionId === sessionId);
  }
}
export function PromotionPage() {
  const client = useQueryClient();
  const sessions = useOptions({ endpoint: "/academics/sessions" });
  const sectionRows = useQuery({ queryKey: ["grid", "/academics/sections", "all"], queryFn: async () => (await api.page<{ id: string; name: string; className: string }>("/academics/sections?pageSize=100")).rows });
  const sections = (sectionRows.data ?? []).map((s) => ({ value: s.id, label: sectionLabel({ ...s }) }));
  const [from, setFrom] = useState({ sessionId: "", sectionId: "" });
  const [to, setTo] = useState({ sessionId: "", sectionId: "" });
  const [actions, setActions] = useState<Record<string, Action>>({});
  const [confirming, setConfirming] = useState(false);
  const source = sectionRows.data?.find((s) => s.id === from.sectionId);
  const sessionName = sessions.data?.find((s) => s.value === from.sessionId)?.label;
  const students = useQuery({ queryKey: ["grid", "/students", "promotion", from], enabled: Boolean(source && sessionName), queryFn: () => everyone(from.sectionId, from.sessionId, { className: source!.className, sectionName: source!.name, sessionName: sessionName! }) });
  const change = (patch: Partial<typeof from>) => { setFrom({ ...from, ...patch }); setActions({}); };
  const chosen = (students.data ?? []).map((s) => ({ ...s, action: actions[s.id] ?? "promote" })).filter((s) => s.action !== "skip");
  const counts = (["promote", "repeat", "graduate"] as const).map((a) => [a, chosen.filter((s) => s.action === a).length] as const).filter(([, n]) => n > 0);
  const problem = !to.sessionId ? "Choose the session to move to" : to.sessionId === from.sessionId ? "Choose a different session to move to" : !to.sectionId && chosen.some((s) => s.action === "promote") ? "Choose the new class and section" : null;
  const run = async () => {
    const { moved } = await api.post<{ moved: number }>("/students/promotion", { fromSessionId: from.sessionId, toSessionId: to.sessionId, students: chosen.map((s) => ({ studentId: s.id, action: s.action, sectionId: s.action === "promote" ? to.sectionId : s.action === "repeat" ? from.sectionId : null })) });
    toast.success(`${moved} student${moved === 1 ? "" : "s"} updated`);
    setActions({});
    await client.invalidateQueries({ queryKey: ["grid"] });
  };
  return (
    <>
      <PageHeader title="Promote students" description="Moves a section to the next session. Earlier years stay on each student's record." />
      <div className="mb-4 grid gap-4 rounded-lg border bg-card p-4 sm:grid-cols-2 lg:grid-cols-4">
        <Pick label="From session" value={from.sessionId} options={sessions.data ?? []} onChange={(sessionId) => change({ sessionId })} /><Pick label="From section" value={from.sectionId} options={sections} onChange={(sectionId) => change({ sectionId })} />
        <Pick label="To session" value={to.sessionId} options={sessions.data ?? []} onChange={(sessionId) => setTo({ ...to, sessionId })} /><Pick label="To section" value={to.sectionId} options={sections} onChange={(sectionId) => setTo({ ...to, sectionId })} />
      </div>
      {students.error ? <ErrorState error={students.error} onRetry={() => void students.refetch()} /> : !source || !sessionName ? <EmptyState title="Choose a session and section" description="The students to move are listed here." /> : !students.data ? <FormSkeleton rows={5} /> : students.data.length === 0 ? <EmptyState title="No active students here" description="Everyone may have moved already." /> : (
        <div className="rounded-lg border bg-card">
          <ul className="divide-y">{students.data.map((s) => <li key={s.id} className="flex items-center justify-between gap-3 px-4 py-2 text-sm"><span className="min-w-0"><span className="block truncate font-medium">{s.fullName}</span><span className="text-xs text-muted-foreground">{[s.admissionNumber, s.rollNumber && `Roll no. ${s.rollNumber}`].filter(Boolean).join(" · ")}</span></span><div className="w-40 shrink-0"><Pick hideLabel label={`Action for ${s.fullName}`} value={actions[s.id] ?? "promote"} options={actionOptions} onChange={(v) => setActions({ ...actions, [s.id]: v as Action })} /></div></li>)}</ul>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t px-4 py-3"><p className="text-sm text-muted-foreground">{problem ?? (counts.length ? counts.map(([a, n]) => `${n} to ${a}`).join(", ") : "No one selected")}</p><Button size="sm" disabled={Boolean(problem) || !chosen.length || chosen.length > 200} onClick={() => setConfirming(true)}>Review and confirm</Button></div>
        </div>
      )}
      <ConfirmDialog open={confirming} onOpenChange={setConfirming} title="Move these students?" description={`${counts.map(([a, n]) => `${n} to ${a}`).join(", ")}. All of them move together, or none if there is a problem.`} confirmLabel="Move students" onConfirm={run} />
    </>
  );
}
