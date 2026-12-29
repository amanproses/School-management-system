"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Award, BookOpen, FileText, History, Layers } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { CommonDataGrid } from "@/components/data-grid/common-data-grid";
import type { GridConfig, GridRow } from "@/components/data-grid/types";
import { FormSkeleton, PageSkeleton } from "@/components/feedback/loaders";
import { EmptyState, ErrorState, StatusBadge } from "@/components/feedback/states";
import { PageHeader } from "@/components/layout/page";
import { Button, buttonVariants } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ChildTabs } from "@/features/records/child-tabs";
import { CountUp } from "@/components/visual/count-up";
import { Meter, Ring, share } from "@/components/visual/figures";
import { PersonMark } from "@/components/visual/person";
import { Facts, Panel } from "@/features/records/panels";
import { asOptions } from "@/features/records/people-fields";
import { api } from "@/lib/api";
import { formatDate, formatDateTime } from "@/lib/format";
import { useSession } from "@/lib/session";
import { CorrectionModal } from "./marks-pages";

interface Line { subject: string; code: string; maxMarks: string; passMarks: string; status: "present" | "absent" | "exempt"; marks: string | null; grade: string | null; passed: boolean | null; remark: string | null }
interface Card { id: string; studentId: string; version: number; isCurrent: boolean; total: string; maxTotal: string; percentage: string; grade: string; result: string; createdAt: string; content: { exam: string; session: string; student: string; admissionNumber: string; className: string; section: string; rollNumber: string | null; lines: Line[] } }
interface Detail extends Card { marks?: { id: string; code: string }[]; versions: { id: string; version: number; percentage: string; grade: string; isCurrent: boolean; createdAt: string }[]; corrections: { id: string; subject: string; fromStatus: string; fromMarks: string | null; toStatus: string; toMarks: string | null; reason: string; createdAt: string; user: { name: string } | null }[] }
const n = (v: string) => String(Number(v));

/** Published results of one student, newest first. */
export function StudentResults({ studentId, title = "Results" }: { studentId: string; title?: string }) {
  const { data, error, refetch } = useQuery({ queryKey: ["report-card", "student", studentId], queryFn: () => api.get<Card[]>(`/exams/students/${studentId}`), staleTime: 0 });
  if (error) return <ErrorState error={error} onRetry={() => void refetch()} />;
  if (!data) return <FormSkeleton rows={3} />;
  return <Panel title={title} icon={Award}>{data.length === 0 ? <EmptyState title="No published results yet" className="py-8" /> : <ul className="sheet-rows divide-y">{data.map((c) => <li key={c.id} className="flex items-center gap-3.5 px-4 py-3 text-sm"><Ring size={46} stroke={5} value={Number(c.percentage)} tone={c.result === "fail" ? "bad" : "area"}><span className="text-xs font-semibold">{c.grade}</span></Ring><Link href={`/app/exams/results/${c.id}`} className="min-w-0 flex-1"><span className="block font-semibold text-area hover:underline">{c.content.exam}</span><span className="text-xs text-muted-foreground">{c.content.className}, {c.content.session}</span></Link><span className="flex items-center gap-3 tabular-nums"><span className="font-semibold">{n(c.percentage)}%</span><StatusBadge status={c.result} /></span></li>)}</ul>}</Panel>;
}
export function ResultsPage() {
  const router = useRouter();
  const { user } = useSession();
  const config = useMemo<GridConfig<GridRow>>(() => ({
    module: "report-cards", title: "Report cards", endpoint: "/exams/report-cards", defaultSort: "examName:asc,fullName:asc", onRowOpen: (r) => router.push(`/app/exams/results/${r.id}`), empty: { title: "No published results yet" },
    columns: [{ key: "fullName", header: "Student", type: "text", width: 210, pinned: "start", mark: "person" }, { key: "examName", header: "Examination", type: "text", width: 220 }, { key: "className", header: "Class", type: "text", width: 110 }, { key: "sectionName", header: "Section", type: "text", width: 100 }, { key: "total", header: "Marks", type: "number", width: 100 }, { key: "maxTotal", header: "Maximum", type: "number", width: 110 }, { key: "percentage", header: "Percentage", type: "number", width: 120 }, { key: "grade", header: "Grade", type: "text", width: 90 }, { key: "result", header: "Result", type: "enum", width: 100, options: asOptions(["pass", "fail"]), render: (r) => <StatusBadge status={String(r.result)} /> }, { key: "admissionNumber", header: "Admission no.", type: "text", width: 130, hidden: true }, { key: "version", header: "Version", type: "number", width: 100, hidden: true }],
  }), [router]);
  return <><PageHeader title="Results" description="Published report cards" />{user.userType === "staff" ? <CommonDataGrid config={config} /> : <ChildTabs>{(s) => <StudentResults studentId={s.id} title={s.fullName} />}</ChildTabs>}</>;
}
const said = (status: string, marks: string | null) => (marks === null ? status : n(marks));
export function ReportCardPage({ id }: { id: string }) {
  const router = useRouter();
  const client = useQueryClient();
  const { can } = useSession();
  const [fixing, setFixing] = useState<Line>();
  const { data: c, error, refetch } = useQuery({ queryKey: ["report-card", id], queryFn: () => api.get<Detail>(`/exams/report-cards/${id}`), staleTime: 0 });
  if (error) return <ErrorState error={error} onRetry={() => void refetch()} />;
  if (!c) return <PageSkeleton />;
  const v = c.content;
  const markOf = (l: Line) => c.marks?.find((m) => m.code === l.code)?.id;
  const correct = can("exam.correct") && c.isCurrent;
  const newest = c.versions.find((x) => x.isCurrent);
  return (
    <>
      <PageHeader media={<PersonMark name={v.student} size="lg" className="size-12 text-base" />} title={v.student} description={`${v.exam}, ${v.session}`} actions={<a href={`/api/v1/exams/report-cards/${c.id}/pdf`} target="_blank" rel="noreferrer" className={buttonVariants({ size: "sm", variant: "outline" })}><FileText /> Open report card</a>} />
      {!c.isCurrent && newest && <p className="mb-4 rounded-md border border-warning/25 bg-warning/8 px-3 py-2 text-sm">This is an earlier version. <Link className="font-medium underline" href={`/app/exams/results/${newest.id}`}>Open the current one</Link></p>}
      <div className="stagger grid items-start gap-4 lg:grid-cols-[20rem_1fr]">
        <Panel title="Result" icon={Award} actions={<StatusBadge status={c.result} />}>
          <div className="relative overflow-hidden border-b px-4 py-5"><span aria-hidden className="ruled absolute inset-0 [mask-image:none] opacity-60" />
            <div className="relative flex items-center gap-5"><Ring size={104} stroke={10} value={Number(c.percentage)} tone={c.result === "fail" ? "bad" : "area"}><span className="text-xl font-semibold tracking-tight"><CountUp value={`${n(c.percentage)}%`} /></span></Ring><p><span className="block text-xs text-muted-foreground">Grade</span><span className="font-heading text-4xl font-semibold text-area">{c.grade}</span></p></div>
          </div>
          <Facts items={[["Marks", `${n(c.total)} of ${n(c.maxTotal)}`], ["Class", `${v.className} – ${v.section}`], ["Admission number", v.admissionNumber], ["Roll number", v.rollNumber]]} />
        </Panel>
        <div className="min-w-0 space-y-4">
        <Panel title="Subjects" icon={BookOpen}><Table><TableHeader><TableRow><TableHead className="pl-4">Subject</TableHead><TableHead className="text-right">Marks</TableHead><TableHead>Grade</TableHead><TableHead>Result</TableHead><TableHead className="hidden sm:table-cell">Remark</TableHead>{correct && <TableHead><span className="sr-only">Actions</span></TableHead>}</TableRow></TableHeader>
          <TableBody>{v.lines.map((l) => <TableRow key={l.code}><TableCell className="pl-4 font-medium">{l.subject}</TableCell><TableCell className="text-right tabular-nums">{l.status === "present" ? <span className="flex items-center justify-end gap-3"><Meter value={share(Number(l.marks), Number(l.maxMarks))} tone={l.passed === false ? "bad" : "area"} className="hidden w-28 md:block" /><span className="font-semibold">{`${n(l.marks!)} / ${n(l.maxMarks)}`}</span></span> : l.status === "absent" ? "Absent" : "Exempt"}</TableCell><TableCell>{l.grade ?? "–"}</TableCell><TableCell>{l.passed === null ? "–" : <StatusBadge status={l.passed ? "pass" : "fail"} />}</TableCell><TableCell className="hidden text-muted-foreground sm:table-cell">{l.remark}</TableCell>{correct && <TableCell className="text-right">{markOf(l) && <Button size="sm" variant="ghost" aria-label={`Correct ${l.subject}`} onClick={() => setFixing(l)}>Correct</Button>}</TableCell>}</TableRow>)}</TableBody></Table></Panel>
        {c.corrections.length > 0 && <Panel title="Corrections" icon={History}><ul className="divide-y">{c.corrections.map((x) => <li key={x.id} className="px-4 py-2.5 text-sm"><span className="font-medium">{x.subject}: {said(x.fromStatus, x.fromMarks)} to {said(x.toStatus, x.toMarks)}</span><span className="block text-xs text-muted-foreground">{x.reason}. {x.user?.name}, {formatDateTime(x.createdAt)}</span></li>)}</ul></Panel>}
        {c.versions.length > 1 && <Panel title="Versions" icon={Layers}><ul className="divide-y">{c.versions.map((x) => <li key={x.id} className="flex items-center justify-between px-4 py-2 text-sm"><Link href={`/app/exams/results/${x.id}`} className="font-medium text-primary hover:underline">Version {x.version}</Link><span className="text-muted-foreground tabular-nums">{n(x.percentage)}%, {x.grade}, {formatDate(x.createdAt.slice(0, 10))}</span></li>)}</ul></Panel>}
        </div>
      </div>
      {fixing && <CorrectionModal markId={markOf(fixing)!} title={`${v.student}, ${fixing.subject}`} max={fixing.maxMarks} value={fixing} onClose={() => setFixing(undefined)} onDone={async () => {
        await Promise.all([["report-card"], ["mark-sheet"], ["grid", "/exams/report-cards"]].map((queryKey) => client.invalidateQueries({ queryKey })));
        const cards = await api.get<Card[]>(`/exams/students/${c.studentId}`);
        const next = cards.find((x) => x.content.exam === v.exam && x.content.session === v.session);
        if (next) router.replace(`/app/exams/results/${next.id}`);
      }} />}
    </>
  );
}
