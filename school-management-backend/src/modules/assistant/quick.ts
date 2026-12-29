import { School } from '../../database/models/index.ts';
import type { AuthContext } from '../../shared/auth-context.ts';
import { AppError, forbidden, notFound } from '../../shared/errors.ts';
import { runTool } from './tools.ts';

/** Answers to common questions, written from the records without the AI. They are exact and take a moment. */
interface Child { name: string; attendance: { percent: number | null; absent: number; today: string | null } | null; fees: { balance: string; overdue: string; nextDueOn: string | null } | null; homework: { title: string; subject: string; dueOn: string }[] | null; exams: { result: { exam: string; percentage: string; grade: string; result: string } | null } | null; lessons: Lesson[] | null }
interface Lesson { startsAt: string; endsAt: string; subject: string; section: string; room: string | null }
interface Today {
  day: { children: Child[] | null; teaching: { lessons: Lesson[] } | null };
  school: { people?: { students: number; staff: number; pendingAdmissions: number; pendingLeaves: number }; attendanceToday?: { marked: number; present: number; absent: number; leave: number; rate: number | null }; fees?: { outstanding: string; overdue: string; collectedMonth: string; collectedToday: string } };
}
type Money = (amount: string) => string;
interface Quick { label: (auth: AuthContext) => string; available: (auth: AuthContext) => boolean; page: string; write: (today: Today, money: Money) => string }

const portal = (auth: AuthContext) => auth.userType === 'parent' || auth.userType === 'student';
const date = (d: string) => d.slice(0, 10).split('-').reverse().join('-');
const word = (s: string) => s.replaceAll('_', ' ');
const lessons = (rows: Lesson[] | null | undefined, showSection: boolean) => (rows?.length ? rows.map((l) => `${l.startsAt.slice(0, 5)} to ${l.endsAt.slice(0, 5)}: ${l.subject}${showSection ? `, ${l.section}` : ''}${l.room ? ` (${l.room})` : ''}`).join('\n') : 'No lessons today.');
const each = (today: Today, write: (c: Child) => string) => {
  const children = today.day.children ?? [];
  if (!children.length) return 'No student with a class in the current session is linked to your account.';
  return children.map((c) => (children.length > 1 ? `${c.name}\n${write(c)}` : write(c))).join('\n\n');
};

const quick: Record<string, Quick> = {
  fees: { label: () => 'Pending fees', page: '/app/fees/invoices', available: (a) => portal(a) && a.can('fee.view'), write: (t, money) => each(t, ({ fees: f }) => (!f || !Number(f.balance) ? 'No fees are pending.' : `Pending: ${money(f.balance)}${Number(f.overdue) ? `\nOverdue: ${money(f.overdue)}` : ''}${f.nextDueOn ? `\nOldest unpaid due date: ${date(f.nextDueOn)}` : ''}`)) },
  attendance: { label: () => 'Attendance', page: '/app/attendance', available: (a) => portal(a) && a.can('attendance.view'), write: (t) => each(t, ({ attendance: a }) => (!a || a.percent === null ? 'No attendance is marked in this session.' : `Attendance this session: ${a.percent}%\nDays absent: ${a.absent}\nToday: ${a.today ? word(a.today) : 'not marked'}`)) },
  timetable: { label: () => 'Today’s timetable', page: '/app/timetable', available: (a) => a.can('timetable.view') && (portal(a) || a.can('attendance.mark')) && !a.can('timetable.manage'), write: (t) => (t.day.children ? each(t, (c) => lessons(c.lessons, false)) : lessons(t.day.teaching?.lessons, true)) },
  homework: { label: () => 'Homework to do', page: '/app/homework', available: (a) => portal(a) && a.can('homework.view'), write: (t) => each(t, ({ homework: h }) => (h?.length ? h.map((x) => `${x.subject}: ${x.title}, due ${date(x.dueOn)}`).join('\n') : 'No homework is waiting.')) },
  result: { label: () => 'Latest result', page: '/app/exams/results', available: (a) => portal(a) && a.can('exam.view'), write: (t) => each(t, ({ exams: e }) => (e?.result ? `${e.result.exam}: ${Number(e.result.percentage)}%, grade ${e.result.grade}, ${e.result.result}` : 'No result is published yet.')) },
  school_attendance: { label: () => 'Attendance today', page: '/app/attendance', available: (a) => a.userType === 'staff' && a.canAny(['attendance.view_all', 'reports.view']), write: ({ school: { attendanceToday: a } }) => (a?.marked ? `Marked today: ${a.marked}\nPresent: ${a.present}\nAbsent: ${a.absent}\nOn leave: ${a.leave}${a.rate === null ? '' : `\nRate: ${a.rate}%`}` : 'No attendance is marked today yet.') },
  school_fees: { label: () => 'Fee summary', page: '/app/fees/invoices', available: (a) => a.userType === 'staff' && a.canAny(['fee.collect', 'reports.financial']), write: ({ school: { fees: f } }, money) => (f ? `Still owed: ${money(f.outstanding)}\nOverdue: ${money(f.overdue)}\nCollected today: ${money(f.collectedToday)}\nCollected this month: ${money(f.collectedMonth)}` : 'No fee figures are available.') },
  school_people: { label: () => 'Students and staff', page: '/app', available: (a) => a.userType === 'staff' && a.canAny(['student.view_all', 'reports.administrative']), write: ({ school: { people: p } }) => (p ? `Active students: ${p.students}\nActive staff: ${p.staff}\nOpen admissions: ${p.pendingAdmissions}\nLeave requests waiting: ${p.pendingLeaves}` : 'No figures are available.') },
};

export const quickFor = (auth: AuthContext) => Object.entries(quick).filter(([, q]) => q.available(auth)).map(([id, q]) => ({ id, label: q.label(auth) }));
export async function runQuick(auth: AuthContext, id: string) {
  const chosen = Object.hasOwn(quick, id) ? quick[id] : undefined;
  if (!chosen) throw notFound('Question');
  if (!chosen.available(auth)) throw forbidden();
  const result = await runTool(auth, 'get_today', {});
  if (!result.ok) throw new AppError(result.error.code === 'INTERNAL' ? 500 : 403, result.error.code, result.error.message);
  const school = await School.findByPk(auth.schoolId!, { attributes: ['currency', 'locale'] });
  const format = new Intl.NumberFormat(school?.locale ?? 'en-IN', { style: 'currency', currency: school?.currency ?? 'INR' });
  return { label: chosen.label(auth), text: chosen.write(result.data as Today, (amount) => format.format(Number(amount))), page: chosen.page, checkedAt: result.checkedAt };
}
