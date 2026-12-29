"use client";
import { StatusBadge } from "@/components/feedback/states";
import { formatDate } from "@/lib/format";
import { LinkRows, Lessons, Widget, type Lesson } from "./widgets";

export interface Teaching {
  lessons: Lesson[];
  sections: { id: string; name: string; className: string; total: number; marked: number; absent: number }[];
  homework: { id: string; title: string; dueOn: string; count: number }[];
  sheets: { id: string; status: string; exam: string; subject: string; section: string }[];
}
/** What a teacher has to do today. */
export function TeacherDashboard({ teaching: t }: { teaching: Teaching }) {
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <Widget title="Today’s lessons" href="/app/timetable" link="Timetable"><Lessons lessons={t.lessons} forTeacher /></Widget>
      <Widget title="Attendance to mark" href="/app/attendance"><LinkRows empty="You have no section to mark." rows={t.sections.map((s) => ({ id: s.id, href: "/app/attendance", title: `${s.className} – ${s.name}`, detail: `${s.total} students`, end: s.total > 0 && s.marked >= s.total ? <StatusBadge status="completed" label={s.absent ? `Marked, ${s.absent} absent` : "Marked"} /> : <StatusBadge status="pending" label={s.marked ? `${s.marked} of ${s.total}` : "Not marked"} /> }))} /></Widget>
      <Widget title="Homework to review" href="/app/homework" link="View all"><LinkRows empty="No submitted work is waiting." rows={t.homework.map((h) => ({ id: h.id, href: `/app/homework/${h.id}`, title: h.title, detail: `Due ${formatDate(h.dueOn)}`, end: `${h.count} to review` }))} /></Widget>
      <Widget title="Marks to enter" href="/app/exams/marks" link="View all"><LinkRows empty="No mark sheets are open." rows={t.sheets.map((s) => ({ id: s.id, href: `/app/exams/marks/${s.id}`, title: `${s.subject}, ${s.section}`, detail: s.exam, end: <StatusBadge status={s.status} /> }))} /></Widget>
    </div>
  );
}
