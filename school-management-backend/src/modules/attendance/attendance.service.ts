import { Op, type WhereOptions } from 'sequelize';
import { z } from 'zod';
import { inTransaction } from '../../database/connection.ts';
import { AttendanceCorrection, Section, Student, StudentAttendance, StudentEnrollment } from '../../database/models/index.ts';
import { ATTENDANCE } from '../../database/models/classroom.ts';
import { audit } from '../../shared/audit.ts';
import type { AuthContext } from '../../shared/auth-context.ts';
import { conflict, found, notFound, unprocessable } from '../../shared/errors.ts';
import { dateSchema, text, today } from '../../shared/person.ts';
import { assignmentsOf, currentSession, findStudent, isPortal, studentScope } from '../students/student-scope.ts';

/** Sections whose attendance the user works with. Undefined means every section. */
async function sectionsOf(auth: AuthContext) {
  if (auth.can('attendance.view_all')) return undefined;
  return [...new Set((await assignmentsOf(auth)).map((a) => a.sectionId))];
}
async function assertSection(auth: AuthContext, sectionId: string) {
  const own = await sectionsOf(auth);
  // The same answer as for a section that does not exist.
  if (own && !own.includes(sectionId)) throw notFound('Section');
}
export async function attendanceScope(auth: AuthContext): Promise<WhereOptions | undefined> {
  if (isPortal(auth)) {
    const scope = await studentScope(auth);
    return { studentId: (await Student.findAll({ attributes: ['id'], where: scope })).map((s) => s.id) };
  }
  const own = await sectionsOf(auth);
  return own && { sectionId: own };
}
const enrolledOn = (date: string) => ({ enrolledOn: { [Op.lte]: date }, [Op.or]: [{ endedOn: null }, { endedOn: { [Op.gte]: date } }] });

/** The sections a teacher marks, with how far each one is on that day. */
export async function sectionProgress(auth: AuthContext, date: string) {
  const session = await currentSession();
  if (!session || isPortal(auth)) return { date, sections: [] };
  const own = await sectionsOf(auth);
  const sections = await Section.findAll({ where: { ...(own ? { id: own } : {}), isActive: true }, include: [{ association: 'class', required: true }], order: [['class', 'sortOrder', 'ASC'], ['class', 'name', 'ASC'], ['name', 'ASC']] });
  const [enrollments, marks] = await Promise.all([
    StudentEnrollment.findAll({ attributes: ['studentId', 'sectionId'], where: { sessionId: session.id, sectionId: sections.map((s) => s.id), ...enrolledOn(date) } }),
    StudentAttendance.findAll({ attributes: ['studentId', 'status'], where: { sessionId: session.id, date } }),
  ]);
  const statusOf = new Map(marks.map((m) => [m.studentId, m.status]));
  return {
    date,
    sections: sections.map((s) => {
      const ids = enrollments.filter((e) => e.sectionId === s.id).map((e) => e.studentId);
      const marked = ids.filter((id) => statusOf.has(id));
      return { id: s.id, name: s.name, className: (s as unknown as { class: { name: string } }).class.name, total: ids.length, marked: marked.length, absent: marked.filter((id) => statusOf.get(id) === 'absent').length };
    }),
  };
}

export async function sectionDay(auth: AuthContext, sectionId: string | undefined, date: string) {
  if (!sectionId) return { date, rows: [] };
  await assertSection(auth, sectionId);
  const session = found(await currentSession(), 'Current session');
  const enrollments = await StudentEnrollment.findAll({ where: { sessionId: session.id, sectionId, ...enrolledOn(date) }, include: [{ association: 'student', attributes: ['id', 'fullName', 'admissionNumber', 'photoFileId'], required: true }] });
  const marks = new Map((await StudentAttendance.findAll({ where: { sessionId: session.id, date, studentId: enrollments.map((e) => e.studentId) } })).map((m) => [m.studentId, m]));
  const rows = enrollments.map((e) => {
    const student = (e as unknown as { student: { id: string; fullName: string; admissionNumber: string } }).student;
    const mark = marks.get(e.studentId);
    return { id: student.id, fullName: student.fullName, admissionNumber: student.admissionNumber, rollNumber: e.rollNumber, attendanceId: mark?.id ?? null, status: mark?.status ?? null, note: mark?.note ?? null };
  });
  const roll = (r: { rollNumber: string | null }) => r.rollNumber ?? '\uffff';
  return { date, rows: rows.sort((a, b) => roll(a).localeCompare(roll(b), 'en', { numeric: true }) || a.fullName.localeCompare(b.fullName)) };
}

export const markSchema = z.object({
  sectionId: z.uuid('Choose a section'), date: dateSchema().refine((d) => d <= today(), 'Attendance cannot be marked for a future date'),
  entries: z.array(z.object({ studentId: z.uuid(), status: z.enum(ATTENDANCE), note: text(255) })).min(1).max(300),
}).refine((v) => new Set(v.entries.map((e) => e.studentId)).size === v.entries.length, { path: ['entries'], message: 'A student is listed twice' });

/** Adds missing marks only. A saved mark is changed through a correction, which asks for a reason. */
export const markSection = (auth: AuthContext, { sectionId, date, entries }: z.output<typeof markSchema>) =>
  inTransaction(async () => {
    await assertSection(auth, sectionId);
    const section = found(await Section.findByPk(sectionId, { lock: true, include: [] }), 'Section');
    const session = found(await currentSession(), 'Current session');
    if (session.status === 'closed') throw unprocessable('This session is closed');
    if (date < session.startsOn || date > session.endsOn) throw unprocessable(`Choose a date in the session ${session.name}`);
    const ids = entries.map((e) => e.studentId);
    if ((await StudentEnrollment.count({ where: { sessionId: session.id, sectionId, studentId: ids, ...enrolledOn(date) } })) !== ids.length) throw notFound('Student');
    const saved = new Map((await StudentAttendance.findAll({ where: { sessionId: session.id, date, studentId: ids } })).map((m) => [m.studentId, m.status]));
    if (entries.some((e) => saved.has(e.studentId) && saved.get(e.studentId) !== e.status)) throw conflict('Attendance was already submitted for some of these students. Reload the page and use a correction to change it.');
    const fresh = entries.filter((e) => !saved.has(e.studentId));
    await StudentAttendance.bulkCreate(fresh.map((e) => ({ ...e, sessionId: session.id, sectionId, date, markedBy: auth.userId })));
    if (fresh.length) await audit({ action: 'attendance.mark', entityType: 'section', entityId: section.id, summary: `${date}, ${fresh.length} students` });
    return { saved: fresh.length };
  });

export const correctionSchema = z.object({ status: z.enum(ATTENDANCE), reason: z.string().trim().min(3, 'Give a reason').max(500) });
export const correct = (auth: AuthContext, id: string, { status, reason }: z.output<typeof correctionSchema>) =>
  inTransaction(async () => {
    const scope = await attendanceScope(auth);
    const row = found(await StudentAttendance.findOne({ where: { [Op.and]: [{ id }, ...(scope ? [scope] : [])] } as WhereOptions, lock: true }), 'Attendance');
    if (row.status === status) throw unprocessable('This is already the saved status');
    const before = row.get({ plain: true });
    await AttendanceCorrection.create({ attendanceId: id, fromStatus: row.status, toStatus: status, reason, correctedBy: auth.userId });
    await row.update({ status });
    await audit({ action: 'attendance.correct', entityType: 'student', entityId: row.studentId, summary: `${row.date}: ${reason}`, before, after: row.get({ plain: true }) });
    return row;
  });
export async function corrections(auth: AuthContext, id: string) {
  const scope = await attendanceScope(auth);
  found(await StudentAttendance.findOne({ where: { [Op.and]: [{ id }, ...(scope ? [scope] : [])] } as WhereOptions }), 'Attendance');
  return AttendanceCorrection.findAll({ where: { attendanceId: id }, include: [{ association: 'user', attributes: ['name'] }], order: [['createdAt', 'DESC']] });
}

/** A late day counts as attended and a half day as half. Leave and absence count as not attended. */
export function attendanceRate(counts: Record<string, number>) {
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const attended = (counts.present ?? 0) + (counts.late ?? 0) + (counts.half_day ?? 0) / 2;
  return { total, attended, percent: total ? Math.round((attended / total) * 1000) / 10 : null };
}
export async function studentSummary(auth: AuthContext, studentId: string) {
  const student = await findStudent(auth, studentId);
  const session = await currentSession();
  const days = session ? await StudentAttendance.findAll({ attributes: ['id', 'date', 'status', 'note'], where: { studentId: student.id, sessionId: session.id }, order: [['date', 'DESC']] }) : [];
  const counts = Object.fromEntries(ATTENDANCE.map((s) => [s, days.filter((d) => d.status === s).length]));
  return { session: session?.name ?? null, counts, ...attendanceRate(counts), days };
}
