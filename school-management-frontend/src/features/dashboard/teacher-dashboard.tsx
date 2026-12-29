"use client";
import { ClipboardCheck, Clock, NotebookPen, PenLine } from "lucide-react";
import { StatusBadge } from "@/components/feedback/states";
import { DateLeaf, Ring, share, Stat, StatRow } from "@/components/visual/figures";
import { ThingMark } from "@/components/visual/person";
import { localToday } from "@/lib/format";
import { LinkRows, Lessons, Notices, Widget, type Lesson, type Notice } from "./widgets";

export interface Teaching {
  lessons: Lesson[];
  sections: { id: string; name: string; className: string; total: number; marked: number; absent: number }[];
  homework: { id: string; title: string; dueOn: string; count: number }[];
  sheets: { id: string; status: string; exam: string; subject: string; section: string }[];
}
/** What a teacher has to do today. */
export function TeacherDashboard({ teaching: t, notices }: { teaching: Teaching; notices: Notice[] }) {
  const done = t.sections.filter((s) => s.total > 0 && s.marked >= s.total).length;
  const toReview = t.homework.reduce((n, h) => n + Number(h.count), 0);
  return (
    <>
      <StatRow label="Your day">
        <Stat area="classroom" label="Lessons today" value={String(t.lessons.length)} hint={t.lessons[0] ? `First at ${t.lessons[0].startsAt.slice(0, 5)}` : "A free day"} href="/app/timetable" icon={Clock} />
        <Stat area="people" label="Sections marked" value={`${done} of ${t.sections.length}`} hint="Attendance" meter={share(done, t.sections.length)} href="/app/attendance" icon={ClipboardCheck} />
        <Stat area="academics" label="Work to review" value={String(toReview)} hint={toReview ? "Homework handed in" : "Nothing waiting"} href="/app/homework" icon={NotebookPen} />
        <Stat area="exams" label="Open mark sheets" value={String(t.sheets.length)} hint={t.sheets.length ? "Marks to enter" : "Nothing to enter"} href="/app/exams/marks" icon={PenLine} />
      </StatRow>
      <div className="stagger grid items-start gap-4 lg:grid-cols-2">
        <div className="space-y-4">
          <Widget title="Today’s lessons" area="classroom" icon={Clock} href="/app/timetable" link="Timetable"><Lessons lessons={t.lessons} forTeacher /></Widget>
          <Notices notices={notices} />
        </div>
        <div className="space-y-4">
          <Widget title="Attendance to mark" area="people" icon={ClipboardCheck} href="/app/attendance"><LinkRows empty="You have no section to mark." rows={t.sections.map((s) => ({ id: s.id, href: "/app/attendance", title: `${s.className} – ${s.name}`, detail: `${s.total} students`, start: <Ring size={34} stroke={4} value={share(s.marked, s.total)} />, end: s.total > 0 && s.marked >= s.total ? <StatusBadge status="completed" label={s.absent ? `Marked, ${s.absent} absent` : "Marked"} /> : <StatusBadge status="pending" label={s.marked ? `${s.marked} of ${s.total}` : "Not marked"} /> }))} /></Widget>
          <Widget title="Homework to review" area="academics" icon={NotebookPen} href="/app/homework" link="View all"><LinkRows empty="No submitted work is waiting." rows={t.homework.map((h) => ({ id: h.id, href: `/app/homework/${h.id}`, title: h.title, detail: h.dueOn < localToday() ? "Past its due date" : "Still open", start: <DateLeaf date={h.dueOn} />, end: `${h.count} to review` }))} /></Widget>
          <Widget title="Marks to enter" area="exams" icon={PenLine} href="/app/exams/marks" link="View all"><LinkRows empty="No mark sheets are open." rows={t.sheets.map((s) => ({ id: s.id, href: `/app/exams/marks/${s.id}`, title: `${s.subject}, ${s.section}`, detail: s.exam, start: <ThingMark name={s.subject} className="size-9" />, end: <StatusBadge status={s.status} /> }))} /></Widget>
        </div>
      </div>
    </>
  );
}
