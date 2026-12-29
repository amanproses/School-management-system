"use client";
import { StatusBadge } from "@/components/feedback/states";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatDate, formatMoney } from "@/lib/format";
import { useSession } from "@/lib/session";
import { LinkRows, Lessons, Notices, Nothing, Widget, type Lesson, type Notice } from "./widgets";

export interface ChildCard {
  id: string; name: string; section: string; lessons: Lesson[] | null;
  attendance: { percent: number | null; absent: number; today: string | null } | null;
  fees: { balance: string; overdue: string; nextDueOn: string | null } | null;
  homework: { id: string; title: string; dueOn: string; subject: string }[] | null;
  exams: { papers: { id: string; exam: string; subject: string; date: string; startsAt: string }[]; result: { id: string; exam: string; percentage: string; grade: string | null; result: string } | null } | null;
}
function Child({ child: c, notices, today }: { child: ChildCard; notices: Notice[]; today: string }) {
  const { school } = useSession();
  const money = (v: string) => formatMoney(v, school?.currency, school?.locale);
  return (
    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      {c.attendance && (
        <Widget title="Attendance" href="/app/attendance">
          <p className="flex flex-wrap items-baseline justify-between gap-2"><span className="text-3xl font-semibold tracking-tight tabular-nums">{c.attendance.percent === null ? "–" : `${c.attendance.percent}%`}</span>{c.attendance.today ? <StatusBadge status={c.attendance.today} /> : <span className="text-xs text-muted-foreground">Not marked today</span>}</p>
          <p className="mt-1 text-xs text-muted-foreground">{c.attendance.absent === 0 ? "No absences this session" : `${c.attendance.absent} ${c.attendance.absent === 1 ? "day" : "days"} absent this session`}</p>
        </Widget>
      )}
      {c.fees && (
        <Widget title="Fees" href="/app/fees/invoices" link={Number(c.fees.balance) > 0 ? "View and pay" : "Open"}>
          <p className="text-3xl font-semibold tracking-tight tabular-nums">{money(c.fees.balance)}</p>
          <p className="mt-1 text-xs text-muted-foreground">{Number(c.fees.balance) === 0 ? "Nothing to pay" : Number(c.fees.overdue) > 0 ? <span className="font-medium text-destructive">{money(c.fees.overdue)} overdue</span> : `Next due ${formatDate(c.fees.nextDueOn)}`}</p>
        </Widget>
      )}
      {c.lessons && <Widget title="Today’s lessons" href="/app/timetable" link="Timetable" className="md:row-span-2"><Lessons lessons={c.lessons} /></Widget>}
      {c.homework && <Widget title="Homework to do" href="/app/homework" link="View all"><LinkRows empty="Nothing left to hand in." rows={c.homework.map((h) => ({ id: h.id, href: `/app/homework/${h.id}`, title: h.title, detail: h.subject, end: h.dueOn < today ? <StatusBadge status="late" /> : `Due ${formatDate(h.dueOn)}` }))} /></Widget>}
      {c.exams && (
        <Widget title="Examinations" href="/app/exams/results" link="Results">
          {c.exams.result && <p className="mb-2 flex items-center justify-between gap-3 rounded-lg bg-muted px-3 py-2 text-sm"><span className="min-w-0"><span className="block truncate font-medium">{c.exams.result.exam}</span><span className="text-xs text-muted-foreground">{[`${Number(c.exams.result.percentage)}%`, c.exams.result.grade && `grade ${c.exams.result.grade}`].filter(Boolean).join(", ")}</span></span><StatusBadge status={c.exams.result.result} /></p>}
          {c.exams.papers.length ? <ul className="divide-y text-sm">{c.exams.papers.map((p) => <li key={p.id} className="flex justify-between gap-3 py-2"><span className="min-w-0"><span className="block truncate font-medium">{p.subject}</span><span className="block truncate text-xs text-muted-foreground">{p.exam}</span></span><span className="shrink-0 text-right text-xs text-muted-foreground tabular-nums">{formatDate(p.date)}<br />{p.startsAt.slice(0, 5)}</span></li>)}</ul> : <Nothing>No papers are planned.</Nothing>}
        </Widget>
      )}
      <Notices notices={notices} className="md:col-span-2 xl:col-span-3" />
    </div>
  );
}
/** Parents see one tab for each child. A student sees only themselves. */
export function FamilyDashboard({ cards, notices, today }: { cards: ChildCard[]; notices: Notice[]; today: string }) {
  if (!cards.length) return <div className="space-y-4"><Widget title="Your children"><Nothing>No student with a class in this session is linked to your account. Ask the school office for help.</Nothing></Widget><Notices notices={notices} /></div>;
  if (cards.length === 1) return <Child child={cards[0]!} notices={notices} today={today} />;
  return (
    <Tabs defaultValue={cards[0]!.id} className="gap-4">
      <TabsList className="max-w-full justify-start overflow-x-auto">{cards.map((c) => <TabsTrigger key={c.id} value={c.id}>{c.name}</TabsTrigger>)}</TabsList>
      {cards.map((c) => <TabsContent key={c.id} value={c.id} className="space-y-3"><p className="text-sm text-muted-foreground">{c.section}</p><Child child={c} notices={notices} today={today} /></TabsContent>)}
    </Tabs>
  );
}
