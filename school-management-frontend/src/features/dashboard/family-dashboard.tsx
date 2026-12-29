"use client";
import { Award, ClipboardCheck, Clock, NotebookPen, Wallet } from "lucide-react";
import { StatusBadge } from "@/components/feedback/states";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { CountUp } from "@/components/visual/count-up";
import { DateLeaf, Ring } from "@/components/visual/figures";
import { PersonMark } from "@/components/visual/person";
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
    <div className="stagger grid items-start gap-4 lg:grid-cols-3">
      <div className="min-w-0 space-y-4 lg:col-span-2">
        <div className="grid gap-4 sm:grid-cols-2">
          {c.attendance && (
            <Widget title="Attendance" area="classroom" icon={ClipboardCheck} href="/app/attendance">
              <div className="flex items-center gap-4">
                <Ring value={c.attendance.percent ?? 0} size={92} stroke={9} tone={c.attendance.percent !== null && c.attendance.percent < 75 ? "bad" : "area"}><span className="text-xl font-semibold tracking-tight"><CountUp value={c.attendance.percent === null ? "–" : `${c.attendance.percent}%`} /></span></Ring>
                <div className="min-w-0 space-y-1.5 text-sm">
                  {c.attendance.today ? <p className="flex flex-wrap items-center gap-2">Today <StatusBadge status={c.attendance.today} /></p> : <p className="font-medium">Not marked today</p>}
                  <p className="text-xs text-muted-foreground">{c.attendance.absent === 0 ? "No absences this session" : `${c.attendance.absent} ${c.attendance.absent === 1 ? "day" : "days"} absent this session`}</p>
                </div>
              </div>
            </Widget>
          )}
          {c.fees && (
            <Widget title="Fees" area="fees" icon={Wallet} href="/app/fees/invoices" link={Number(c.fees.balance) > 0 ? "View and pay" : "Open"}>
              <div className="flex flex-1 flex-col justify-center">
                <p className="text-xs text-muted-foreground">Left to pay</p>
                <p className="text-3xl font-semibold tracking-tight"><CountUp value={money(c.fees.balance)} /></p>
                <p className="mt-1.5 text-xs text-muted-foreground">{Number(c.fees.balance) === 0 ? <StatusBadge status="paid" label="Nothing to pay" /> : Number(c.fees.overdue) > 0 ? <StatusBadge status="overdue" label={`${money(c.fees.overdue)} overdue`} /> : `Next due ${formatDate(c.fees.nextDueOn)}`}</p>
              </div>
            </Widget>
          )}
        </div>
        {c.homework && <Widget title="Homework to do" area="academics" icon={NotebookPen} href="/app/homework" link="View all"><LinkRows empty="Nothing left to hand in." rows={c.homework.map((h) => ({ id: h.id, href: `/app/homework/${h.id}`, title: h.title, detail: h.subject, start: <DateLeaf date={h.dueOn} />, end: h.dueOn < today ? <StatusBadge status="late" /> : `Due ${formatDate(h.dueOn)}` }))} /></Widget>}
        {c.exams && (
          <Widget title="Examinations" area="exams" icon={Award} href="/app/exams/results" link="Results">
            {c.exams.result && <div className="mb-3 flex items-center gap-4 rounded-xl bg-area/8 px-4 py-3 text-sm"><Ring value={Number(c.exams.result.percentage)} size={56} stroke={6}><span className="text-xs font-semibold">{c.exams.result.grade ?? `${Math.round(Number(c.exams.result.percentage))}%`}</span></Ring><span className="min-w-0 flex-1"><span className="block text-xs text-muted-foreground">Latest result</span><span className="block truncate font-medium">{c.exams.result.exam}</span><span className="text-xs text-muted-foreground">{[`${Number(c.exams.result.percentage)}%`, c.exams.result.grade && `grade ${c.exams.result.grade}`].filter(Boolean).join(", ")}</span></span><StatusBadge status={c.exams.result.result} /></div>}
            {c.exams.papers.length ? <ul className="grid gap-x-6 text-sm sm:grid-cols-2">{c.exams.papers.map((p) => <li key={p.id} className="flex items-center gap-3 py-2"><DateLeaf date={p.date} /><span className="min-w-0"><span className="block truncate font-medium">{p.subject}</span><span className="block truncate text-xs text-muted-foreground">{p.exam}</span><span className="block text-xs text-muted-foreground tabular-nums">Starts at {p.startsAt.slice(0, 5)}</span></span></li>)}</ul> : <Nothing>No papers are planned.</Nothing>}
          </Widget>
        )}
      </div>
      <div className="min-w-0 space-y-4">
        {c.lessons && <Widget title="Today’s lessons" area="classroom" icon={Clock} href="/app/timetable" link="Timetable"><Lessons lessons={c.lessons} /></Widget>}
        <Notices notices={notices} />
      </div>
    </div>
  );
}
/** Parents see one tab for each child. A student sees only themselves. */
export function FamilyDashboard({ cards, notices, today }: { cards: ChildCard[]; notices: Notice[]; today: string }) {
  if (!cards.length) return <div className="space-y-4"><Widget title="Your children"><Nothing>No student with a class in this session is linked to your account. Ask the school office for help.</Nothing></Widget><Notices notices={notices} /></div>;
  if (cards.length === 1) return <Child child={cards[0]!} notices={notices} today={today} />;
  return (
    <Tabs defaultValue={cards[0]!.id} className="gap-4">
      <TabsList className="max-w-full justify-start overflow-x-auto">{cards.map((c) => <TabsTrigger key={c.id} value={c.id}><PersonMark name={c.name} size="sm" className="-ml-1 size-6" />{c.name}</TabsTrigger>)}</TabsList>
      {cards.map((c) => <TabsContent key={c.id} value={c.id} className="space-y-3"><p className="text-sm text-muted-foreground">{c.section}</p><Child child={c} notices={notices} today={today} /></TabsContent>)}
    </Tabs>
  );
}
