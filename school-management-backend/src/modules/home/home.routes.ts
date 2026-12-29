import { Op } from 'sequelize';
import { Announcement, Examination, ExaminationClass, ExamPaper, Homework, HomeworkSubmission, MarkSheet, ReportCard, Section, TimetableEntry, TimetablePeriod } from '../../database/models/index.ts';
import type { AuthContext } from '../../shared/auth-context.ts';
import { createRouter } from '../../shared/http/router.ts';
import { addDays, today } from '../../shared/person.ts';
import { announcementScope } from '../announcements/announcements.service.ts';
import { sectionProgress, studentSummary } from '../attendance/attendance.service.ts';
import { account } from '../fees/payments.service.ts';
import { homeworkScope } from '../homework/homework.service.ts';
import { sheetScope } from '../exams/marks.service.ts';
import { currentSession, employeeOf, isPortal, portalPlacements } from '../students/student-scope.ts';

export const homeRoutes = createRouter('/home');

const weekday = (date: string) => new Date(date).getUTCDay() || 7;
const joined = [{ association: 'subject', attributes: ['id', 'name'] }, { association: 'section', attributes: ['id', 'name'], include: [{ association: 'class', attributes: ['name'] }] }, { association: 'room', attributes: ['name'] }, { association: 'employee', attributes: ['fullName'], paranoid: false }];

async function lessonsToday(where: { sectionId: string } | { employeeId: string }) {
  const session = await currentSession();
  const date = today();
  if (!session || date < session.startsOn || date > session.endsOn) return [];
  const [entries, periods] = await Promise.all([TimetableEntry.findAll({ where: { ...where, sessionId: session.id, dayOfWeek: weekday(date) }, include: joined }), TimetablePeriod.findAll()]);
  const period = new Map(periods.map((p) => [p.id, p]));
  return entries.map((e) => {
    const v = e as unknown as { subject: { name: string }; section: { name: string; class: { name: string } }; room: { name: string } | null; employee: { fullName: string } | null };
    const p = period.get(e.periodId)!;
    return { id: e.id, startsAt: p.startsAt, endsAt: p.endsAt, period: p.name, subject: v.subject.name, section: `${v.section.class.name} – ${v.section.name}`, room: v.room?.name ?? null, teacher: v.employee?.fullName ?? null };
  }).sort((a, b) => a.startsAt.localeCompare(b.startsAt));
}

/** One child as the family sees it on the first page. Parts the role may not see are left out. */
async function childCard(auth: AuthContext, p: Awaited<ReturnType<typeof portalPlacements>>[number]) {
  const date = today();
  const section = (await Section.findByPk(p.sectionId, { include: [{ association: 'class', attributes: ['name'] }] })) as InstanceType<typeof Section> & { class: { name: string } };
  const attendance = async () => {
    const { counts, percent, days } = await studentSummary(auth, p.studentId);
    return { percent, absent: counts.absent, today: days.find((d) => d.date === date)?.status ?? null };
  };
  const fees = async () => {
    const { totals, invoices } = await account(auth, p.studentId);
    return { balance: totals.balance, overdue: totals.overdue, nextDueOn: invoices.find((i) => Number(i.balance) > 0)?.dueOn ?? null };
  };
  const homework = async () => {
    const open = await Homework.findAll({ where: { [Op.and]: [(await homeworkScope(auth))!, { sectionId: p.sectionId, dueOn: { [Op.gte]: addDays(date, -7) } }] }, include: [{ association: 'subject', attributes: ['name'] }], order: [['dueOn', 'ASC']], limit: 30 });
    const done = new Set((await HomeworkSubmission.findAll({ where: { homeworkId: open.map((h) => h.id), studentId: p.studentId, status: ['submitted', 'graded'] }, attributes: ['homeworkId'] })).map((s) => s.homeworkId));
    return open.filter((h) => !done.has(h.id)).slice(0, 4).map((h) => ({ id: h.id, title: h.title, dueOn: h.dueOn, subject: (h as unknown as { subject: { name: string } }).subject.name }));
  };
  const exams = async () => {
    const links = await ExaminationClass.findAll({ where: { classId: section.classId } });
    const shown = await Examination.findAll({ where: { id: links.map((l) => l.examinationId), status: { [Op.ne]: 'draft' } } });
    const names = new Map(shown.map((e) => [e.id, e.name]));
    const papers = await ExamPaper.findAll({ where: { examinationId: [...names.keys()], classId: section.classId, date: { [Op.gte]: date } }, include: [{ association: 'subject', attributes: ['name'] }], order: [['date', 'ASC'], ['startsAt', 'ASC']], limit: 4 });
    const card = await ReportCard.findOne({ where: { studentId: p.studentId, isCurrent: true }, include: [{ association: 'exam', attributes: ['name'] }], order: [['createdAt', 'DESC']] });
    return {
      papers: papers.map((x) => ({ id: x.id, exam: names.get(x.examinationId)!, subject: (x as unknown as { subject: { name: string } }).subject.name, date: x.date, startsAt: x.startsAt })),
      result: card && { id: card.id, exam: (card as unknown as { exam: { name: string } }).exam.name, percentage: card.percentage, grade: card.grade, result: card.result },
    };
  };
  const [a, f, h, e, lessons] = await Promise.all([
    auth.can('attendance.view') ? attendance() : null, auth.can('fee.view') ? fees() : null, auth.can('homework.view') ? homework() : null, auth.can('exam.view') ? exams() : null, auth.can('timetable.view') ? lessonsToday({ sectionId: p.sectionId }) : null,
  ]);
  return { id: p.studentId, name: p.studentName, section: `${section.class.name} – ${section.name}`, attendance: a, fees: f, homework: h, exams: e, lessons };
}

async function teacherDay(auth: AuthContext) {
  const employee = await employeeOf(auth);
  if (!employee?.isTeacher || employee.status === 'left') return null;
  const [lessons, progress, waiting, sheets] = await Promise.all([
    auth.can('timetable.view') ? lessonsToday({ employeeId: employee.id }) : [],
    auth.can('attendance.mark') ? sectionProgress(auth, today()) : null,
    auth.can('homework.grade') ? (async () => {
      const own = await Homework.findAll({ where: (await homeworkScope(auth)) ?? {}, attributes: ['id', 'title', 'dueOn'] });
      const rows = await HomeworkSubmission.findAll({ where: { homeworkId: own.map((h) => h.id), status: 'submitted' }, attributes: ['homeworkId'] });
      return own.map((h) => ({ id: h.id, title: h.title, dueOn: h.dueOn, count: rows.filter((r) => r.homeworkId === h.id).length })).filter((h) => h.count).slice(0, 5);
    })() : [],
    auth.can('exam.marks.enter') ? MarkSheet.findAll({ where: { [Op.and]: [(await sheetScope(auth)) ?? {}, { status: ['open', 'returned'] }] }, include: [{ association: 'exam', attributes: ['name'] }, ...joined.slice(0, 2)], limit: 5 }) : [],
  ]);
  return {
    lessons, sections: progress?.sections ?? [], homework: waiting,
    sheets: sheets.map((s) => {
      const v = s as unknown as { exam: { name: string }; subject: { name: string }; section: { name: string; class: { name: string } } };
      return { id: s.id, status: s.status, exam: v.exam.name, subject: v.subject.name, section: `${v.section.class.name} – ${v.section.name}` };
    }),
  };
}

homeRoutes.get('/', { access: 'school-member', reason: 'Returns only the caller’s own day, limited by the caller’s permissions and records' }, async ({ auth }) => {
  const notices = auth.can('announcement.view')
    ? await Announcement.findAll({ where: { [Op.and]: [await announcementScope(auth), { status: 'published', [Op.or]: [{ expiresOn: null }, { expiresOn: { [Op.gte]: today() } }] }] }, attributes: ['id', 'title', 'category', 'publishedAt'], order: [['publishedAt', 'DESC']], limit: 4 })
    : [];
  const children = isPortal(auth) ? await Promise.all((await portalPlacements(auth)).map((p) => childCard(auth, p))) : null;
  return { today: today(), notices, children, teaching: auth.userType === 'staff' ? await teacherDay(auth) : null };
});
