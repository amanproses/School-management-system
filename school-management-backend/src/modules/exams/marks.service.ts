import { Op, type WhereOptions } from 'sequelize';
import { z } from 'zod';
import { inTransaction } from '../../database/connection.ts';
import { Examination, ExamPaper, MarkSheet, ReportCard, SchoolClass, Section, Student, StudentEnrollment, StudentMark, Subject } from '../../database/models/index.ts';
import { MARK_STATUS } from '../../database/models/exams.ts';
import { audit } from '../../shared/audit.ts';
import type { AuthContext } from '../../shared/auth-context.ts';
import { found, unprocessable } from '../../shared/errors.ts';
import { text } from '../../shared/person.ts';
import { assignmentsOf, isPortal } from '../students/student-scope.ts';

type Sheet = InstanceType<typeof MarkSheet>;
/** Teachers get the sheets of their subjects, and as class teacher every sheet of the section. Families get none. */
export async function sheetScope(auth: AuthContext): Promise<WhereOptions | undefined> {
  if (!isPortal(auth) && auth.can('exam.view_all')) return undefined;
  const own = isPortal(auth) ? [] : await assignmentsOf(auth);
  return own.length ? ({ [Op.or]: own.map((a) => ({ sessionId: a.sessionId, sectionId: a.sectionId, ...(a.subjectId ? { subjectId: a.subjectId } : {}) })) } as WhereOptions) : { id: [] };
}
async function find(auth: AuthContext, id: string, lock = false): Promise<Sheet> {
  const scope = await sheetScope(auth);
  return found(await MarkSheet.findOne({ where: { [Op.and]: [{ id }, ...(scope ? [scope] : [])] } as WhereOptions, ...(lock ? { lock: true } : {}) }), 'Mark sheet');
}
/** A class teacher may read every sheet of the section, but only the subject teacher fills it in. */
const mayEnter = async (auth: AuthContext, s: Sheet) => auth.can('exam.marks.enter') && (auth.can('exam.view_all') || (await assignmentsOf(auth)).some((a) => a.sessionId === s.sessionId && a.sectionId === s.sectionId && a.subjectId === s.subjectId));

async function roster(sheet: Sheet, published: boolean) {
  // After publication the list is the one that was published, whoever joined or left since.
  const rolls = await StudentEnrollment.findAll({ where: { sessionId: sheet.sessionId, ...(published ? {} : { sectionId: sheet.sectionId, status: 'active' }) } });
  const ids = published ? (await ReportCard.findAll({ attributes: ['studentId'], where: { examinationId: sheet.examinationId, sectionId: sheet.sectionId, isCurrent: true } })).map((c) => c.studentId) : rolls.map((e) => e.studentId);
  const roll = new Map(rolls.map((e) => [e.studentId, e.rollNumber]));
  const students = await Student.findAll({ attributes: ['id', 'fullName', 'admissionNumber'], where: { id: ids }, order: [['fullName', 'ASC']], paranoid: !published });
  return students.map((s) => ({ studentId: s.id, fullName: s.fullName, admissionNumber: s.admissionNumber, rollNumber: roll.get(s.id) ?? null }));
}
export async function sheetDetail(auth: AuthContext, id: string) {
  const sheet = await find(auth, id);
  const [exam, paper, section, subject] = [found(await Examination.findByPk(sheet.examinationId)), found(await ExamPaper.findByPk(sheet.paperId)), found(await Section.findByPk(sheet.sectionId)), found(await Subject.findByPk(sheet.subjectId))];
  const [cls, students, marks, enter] = [found(await SchoolClass.findByPk(section.classId)), await roster(sheet, exam.status === 'published'), await StudentMark.findAll({ where: { paperId: paper.id } }), await mayEnter(auth, sheet)];
  const by = new Map(marks.map((m) => [m.studentId, m]));
  return {
    ...sheet.get({ plain: true }), examName: exam.name, examStatus: exam.status, className: cls.name, sectionName: section.name, subjectName: subject.name, date: paper.date, maxMarks: paper.maxMarks, passMarks: paper.passMarks,
    canEnter: enter && exam.status === 'marks_entry' && ['open', 'returned'].includes(sheet.status), canReview: auth.can('exam.approve') && exam.status === 'marks_entry' && ['submitted', 'approved'].includes(sheet.status), canCorrect: auth.can('exam.correct') && exam.status === 'published',
    rows: students.map((s) => { const m = by.get(s.studentId); return { ...s, markId: m?.id ?? null, status: m?.status ?? null, marks: m?.marks ?? null, remark: m?.remark ?? null }; }),
  };
}

export const markFields = {
  status: z.enum(MARK_STATUS), remark: text(255),
  marks: z.union([z.string().trim(), z.number()]).nullish().transform((v) => (v === '' || v === null || v === undefined ? null : String(v))).refine((v) => v === null || /^\d{1,4}(\.\d{1,2})?$/.test(v), 'Enter marks such as 72 or 72.5'),
};
interface MarkInput { status: (typeof MARK_STATUS)[number]; marks: string | null; remark: string | null }
export function validMark(input: MarkInput, max: string, who = 'Marks'): MarkInput {
  if (input.status !== 'present') return { ...input, marks: null };
  if (input.marks === null) throw unprocessable(`${who}: enter the marks, or choose absent or exempt`);
  if (Number(input.marks) > Number(max)) throw unprocessable(`${who}: not more than ${Number(max)}`);
  return { ...input, marks: Number(input.marks).toFixed(2) };
}
export const marksSchema = z.object({ marks: z.array(z.object({ studentId: z.uuid(), ...markFields })).max(500).refine((v) => new Set(v.map((m) => m.studentId)).size === v.length, 'A student is listed twice'), submit: z.boolean().default(false) });
/** Saves the rows that were sent. Submitting needs every student, and closes the sheet for the teacher. */
export const saveMarks = (auth: AuthContext, id: string, { marks, submit }: z.output<typeof marksSchema>) =>
  inTransaction(async () => {
    const sheet = await find(auth, id, true);
    if (!(await mayEnter(auth, sheet))) throw unprocessable('Only the teacher of this subject enters these marks');
    const [exam, paper] = [found(await Examination.findByPk(sheet.examinationId)), found(await ExamPaper.findByPk(sheet.paperId))];
    if (exam.status !== 'marks_entry' || !['open', 'returned'].includes(sheet.status)) throw unprocessable(exam.status === 'published' ? 'Results are published. Ask for a correction.' : 'This sheet was already submitted');
    const students = await roster(sheet, false);
    const names = new Map(students.map((s) => [s.studentId, s.fullName]));
    if (marks.some((m) => !names.has(m.studentId))) throw unprocessable('A student is no longer in this section. Reload the page.');
    const current = new Map((await StudentMark.findAll({ where: { paperId: paper.id }, lock: true })).map((m) => [m.studentId, m]));
    const changes: Record<string, unknown> = {};
    for (const { studentId, ...input } of marks) {
      const values = { ...validMark(input, paper.maxMarks, names.get(studentId)), enteredBy: auth.userId };
      const row = current.get(studentId);
      if (row && row.status === values.status && row.marks === values.marks && row.remark === values.remark) continue;
      if (row) changes[names.get(studentId)!] = `${row.marks ?? row.status} → ${values.marks ?? values.status}`;
      if (row) await row.update(values);
      else current.set(studentId, await StudentMark.create({ ...values, paperId: paper.id, studentId }));
    }
    if (submit) {
      const missing = students.filter((s) => !current.has(s.studentId));
      if (!students.length) throw unprocessable('There are no students in this section');
      if (missing.length) throw unprocessable(`Marks are missing for ${missing.slice(0, 3).map((s) => s.fullName).join(', ')}${missing.length > 3 ? ` and ${missing.length - 3} more` : ''}`);
      await sheet.update({ status: 'submitted', submittedBy: auth.userId, submittedAt: new Date(), reviewNote: null });
    }
    if (submit || Object.keys(changes).length) await audit({ action: submit ? 'marks.submit' : 'marks.change', entityType: 'mark_sheet', entityId: id, summary: exam.name, after: changes });
    return { status: sheet.status };
  });

export const reviewSchema = z.object({ status: z.enum(['approved', 'returned']), note: text(500) }).refine((v) => v.status === 'approved' || v.note, { path: ['note'], message: 'Say what should change' });
export const review = (auth: AuthContext, id: string, { status, note }: z.output<typeof reviewSchema>) =>
  inTransaction(async () => {
    const { examinationId } = await find(auth, id);
    const exam = found(await Examination.findByPk(examinationId, { lock: true }));
    const sheet = await find(auth, id, true);
    if (exam.status !== 'marks_entry') throw unprocessable('Results are already published');
    // An approved sheet may still be returned until the results are published.
    if (sheet.status !== 'submitted' && !(sheet.status === 'approved' && status === 'returned')) throw unprocessable('This sheet is not waiting for review');
    const before = sheet.get({ plain: true });
    await sheet.update({ status, reviewNote: note, reviewedBy: auth.userId, reviewedAt: new Date() });
    await audit({ action: `marks.${status}`, entityType: 'mark_sheet', entityId: id, summary: exam.name, before, after: sheet.get({ plain: true }) });
    return { status };
  });
