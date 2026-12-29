import { Op, type WhereOptions } from 'sequelize';
import { z } from 'zod';
import { inTransaction } from '../../database/connection.ts';
import { AcademicSession, ClassSubject, Examination, ExaminationClass, ExamPaper, ExamType, GradeScale, MarkSheet, Room, SchoolClass, Section, StudentEnrollment, Subject } from '../../database/models/index.ts';
import type { GradeBand } from '../../database/models/exams.ts';
import { audit } from '../../shared/audit.ts';
import type { AuthContext } from '../../shared/auth-context.ts';
import { found, unprocessable } from '../../shared/errors.ts';
import { dateSchema, onlySent, optionalId } from '../../shared/person.ts';
import { isPortal, portalPlacements } from '../students/student-scope.ts';

const STANDARD: GradeBand[] = [['A1', 91, 'Outstanding'], ['A2', 81, 'Excellent'], ['B1', 71, 'Very good'], ['B2', 61, 'Good'], ['C1', 51, 'Fair'], ['C2', 41, 'Satisfactory'], ['D', 33, 'Needs work'], ['E', 0, 'Needs improvement']].map(([grade, from, remark]) => ({ grade: String(grade), from: Number(from), remark: String(remark) }));
export const defaultScale = async () => (await GradeScale.findOne({ where: { isDefault: true } })) ?? (await GradeScale.findOne({ order: [['createdAt', 'ASC']] })) ?? GradeScale.create({ name: 'Standard grades', bands: STANDARD, isDefault: true });
export const bandsSchema = z.array(z.object({ grade: z.string().trim().min(1, 'Enter a grade').max(20), from: z.coerce.number().min(0).max(100), remark: z.string().trim().max(60).nullish().transform((v) => v || null) })).min(1).max(20)
  .refine((v) => new Set(v.map((b) => b.from)).size === v.length && new Set(v.map((b) => b.grade)).size === v.length, 'Each grade and each starting percentage may be used once').refine((v) => v.some((b) => b.from === 0), 'The lowest grade must start at 0')
  .transform((v) => v.sort((a, b) => b.from - a.from));

/** Families see examinations of the child's class once they are open. Staff see all of them; marks have their own scope. */
export async function examScope(auth: AuthContext): Promise<WhereOptions | undefined> {
  if (!isPortal(auth)) return undefined;
  const classes = await ownClasses(auth);
  const links = classes.length ? await ExaminationClass.findAll({ where: { classId: classes } }) : [];
  return { [Op.and]: [{ id: links.map((l) => l.examinationId) }, { status: { [Op.ne]: 'draft' } }] } as WhereOptions;
}
const ownClasses = async (auth: AuthContext) => {
  const places = await portalPlacements(auth);
  return places.length ? (await Section.findAll({ where: { id: places.map((p) => p.sectionId) } })).map((s) => s.classId) : [];
};
const fields = { name: z.string().trim().min(1, 'Enter a name').max(120), examTypeId: z.uuid('Choose a type'), gradeScaleId: optionalId, startsOn: dateSchema('Choose a date'), endsOn: dateSchema('Choose a date'), classIds: z.array(z.uuid()).min(1, 'Choose at least one class').max(60) };
export const createSchema = z.object({ sessionId: z.uuid('Choose a session'), ...fields });
export const updateSchema = z.object(fields).partial();

async function checked(values: { examTypeId?: string | undefined; gradeScaleId?: string | null | undefined; classIds?: string[] | undefined }) {
  if (values.examTypeId) found(await ExamType.findByPk(values.examTypeId), 'Exam type');
  if (values.gradeScaleId) found(await GradeScale.findByPk(values.gradeScaleId), 'Grade scale');
  const ids = [...new Set(values.classIds)];
  if (values.classIds && (await SchoolClass.count({ where: { id: ids } })) !== ids.length) found(null, 'Class');
  return ids;
}
export const create = ({ classIds, ...input }: z.output<typeof createSchema>) =>
  inTransaction(async () => {
    const session = found(await AcademicSession.findByPk(input.sessionId), 'Academic session');
    if (session.status === 'closed') throw unprocessable('This session is closed');
    const ids = await checked({ ...input, classIds });
    assertDates(input, session);
    const exam = await Examination.create({ ...input, gradeScaleId: input.gradeScaleId ?? (await defaultScale()).id });
    await ExaminationClass.bulkCreate(ids.map((classId) => ({ examinationId: exam.id, classId })));
    await audit({ action: 'exam.create', entityType: 'examination', entityId: exam.id, after: exam.get({ plain: true }) });
    return exam;
  });
function assertDates(v: { startsOn: string; endsOn: string }, session: InstanceType<typeof AcademicSession>) {
  if (v.endsOn < v.startsOn) throw unprocessable('The last day must not be before the first day');
  if (v.startsOn < session.startsOn || v.endsOn > session.endsOn) throw unprocessable(`Choose dates within the session ${session.name}`);
}
const locked = async (id: string) => found(await Examination.findByPk(id, { lock: true }), 'Examination');
export const update = (id: string, body: z.output<typeof updateSchema>, raw: object) =>
  inTransaction(async () => {
    const exam = await locked(id);
    if (exam.status === 'published') throw unprocessable('Results are published, so the examination cannot change');
    const before = exam.get({ plain: true });
    const { classIds, gradeScaleId, ...values } = onlySent(body, raw);
    const ids = await checked({ ...values, gradeScaleId, classIds });
    assertDates({ startsOn: values.startsOn ?? exam.startsOn, endsOn: values.endsOn ?? exam.endsOn }, found(await AcademicSession.findByPk(exam.sessionId)));
    const [from, to] = [values.startsOn ?? exam.startsOn, values.endsOn ?? exam.endsOn];
    if (await ExamPaper.count({ where: { examinationId: id, [Op.or]: [{ date: { [Op.lt]: from } }, { date: { [Op.gt]: to } }] } as WhereOptions })) throw unprocessable('Some papers are outside these dates. Move them first.');
    if (classIds) {
      const current = (await ExaminationClass.findAll({ where: { examinationId: id } })).map((c) => c.classId);
      const removed = current.filter((c) => !ids.includes(c));
      if (exam.status !== 'draft' && (removed.length || ids.length !== current.length)) throw unprocessable('Classes cannot change after marks entry has opened');
      await ExamPaper.destroy({ where: { examinationId: id, classId: removed } });
      await ExaminationClass.destroy({ where: { examinationId: id, classId: removed } });
      await ExaminationClass.bulkCreate(ids.filter((c) => !current.includes(c)).map((classId) => ({ examinationId: id, classId })));
    }
    await exam.update({ ...values, ...(gradeScaleId ? { gradeScaleId } : {}) });
    await audit({ action: 'exam.update', entityType: 'examination', entityId: id, before, after: exam.get({ plain: true }) });
    return exam;
  });
export const remove = (id: string) =>
  inTransaction(async () => {
    const exam = await locked(id);
    if (exam.status !== 'draft') throw unprocessable('Only a draft can be deleted');
    await ExamPaper.destroy({ where: { examinationId: id } });
    await ExaminationClass.destroy({ where: { examinationId: id } });
    await exam.destroy();
    await audit({ action: 'exam.delete', entityType: 'examination', entityId: id, summary: exam.name });
  });

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d(:00)?$/, 'Enter a time').transform((v) => v.slice(0, 5) + ':00');
const mark = z.union([z.string(), z.number()]).transform(String).refine((v) => /^\d{1,4}(\.\d{1,2})?$/.test(v), 'Enter marks such as 100');
export const papersSchema = z.object({
  classId: z.uuid(),
  papers: z.array(z.object({ subjectId: z.uuid('Choose a subject'), date: dateSchema('Choose a date'), startsAt: time, endsAt: time, roomId: optionalId, maxMarks: mark.refine((v) => Number(v) > 0, 'More than 0'), passMarks: mark })
    .refine((p) => p.endsAt > p.startsAt, { path: ['endsAt'], message: 'Must be after the start' }).refine((p) => Number(p.passMarks) <= Number(p.maxMarks), { path: ['passMarks'], message: 'Not more than the maximum' })).max(40),
});
/** Sets the papers of one class. Once marks entry is open only dates, times and rooms may still change. */
export const setPapers = (id: string, { classId, papers }: z.output<typeof papersSchema>) =>
  inTransaction(async () => {
    const exam = await locked(id);
    if (exam.status === 'published') throw unprocessable('Results are published, so papers cannot change');
    found(await ExaminationClass.findOne({ where: { examinationId: id, classId } }), 'Class');
    const allowed = new Set((await ClassSubject.findAll({ where: { classId } })).map((s) => s.subjectId));
    if (papers.some((p) => !allowed.has(p.subjectId))) throw unprocessable('A subject is not taught in this class');
    if (new Set(papers.map((p) => p.subjectId)).size !== papers.length) throw unprocessable('A subject is listed twice');
    if (papers.some((p) => p.date < exam.startsOn || p.date > exam.endsOn)) throw unprocessable('Every paper must be within the dates of the examination');
    const rooms = [...new Set(papers.flatMap((p) => p.roomId ?? []))];
    if ((await Room.count({ where: { id: rooms } })) !== rooms.length) found(null, 'Room');
    const order = [...papers].sort((a, b) => `${a.date}${a.startsAt}`.localeCompare(`${b.date}${b.startsAt}`));
    if (order.some((p, i) => i > 0 && order[i - 1]!.date === p.date && order[i - 1]!.endsAt > p.startsAt)) throw unprocessable('Two papers of this class overlap');
    const current = await ExamPaper.findAll({ where: { examinationId: id, classId } });
    const same = (p: (typeof papers)[number]) => current.find((x) => x.subjectId === p.subjectId && Number(x.maxMarks) === Number(p.maxMarks) && Number(x.passMarks) === Number(p.passMarks));
    if (exam.status !== 'draft' && (papers.length !== current.length || !papers.every(same))) throw unprocessable('Marks entry is open, so subjects and marks cannot change. Dates, times and rooms can.');
    await ExamPaper.destroy({ where: { examinationId: id, classId, subjectId: { [Op.notIn]: papers.map((p) => p.subjectId) } } });
    for (const p of papers) {
      const row = current.find((x) => x.subjectId === p.subjectId);
      await (row ? row.update(p) : ExamPaper.create({ ...p, examinationId: id, classId }));
    }
    await audit({ action: 'exam.papers', entityType: 'examination', entityId: id, summary: `${exam.name}, ${papers.length} papers` });
  });

async function missingSheets(exam: InstanceType<typeof Examination>) {
  const papers = await ExamPaper.findAll({ where: { examinationId: exam.id } });
  const enrolled = await StudentEnrollment.findAll({ attributes: ['sectionId', 'classId'], where: { sessionId: exam.sessionId, classId: [...new Set(papers.map((p) => p.classId))], status: 'active' }, group: ['sectionId', 'classId'] });
  const have = new Set((await MarkSheet.findAll({ where: { examinationId: exam.id } })).map((s) => `${s.paperId}:${s.sectionId}`));
  return papers.flatMap((p) => enrolled.filter((e) => e.classId === p.classId && !have.has(`${p.id}:${e.sectionId}`)).map((e) => ({ examinationId: exam.id, paperId: p.id, sessionId: exam.sessionId, sectionId: e.sectionId, subjectId: p.subjectId })));
}
/** Opens marks entry with a sheet for each paper and section. Run again, it adds sheets for sections that got students since. */
export const open = (id: string) =>
  inTransaction(async () => {
    const exam = await locked(id);
    if (exam.status === 'published') throw unprocessable('Results are already published');
    const [classes, papers] = [await ExaminationClass.findAll({ where: { examinationId: id }, include: [{ association: 'class' }] }), await ExamPaper.findAll({ where: { examinationId: id } })];
    const empty = classes.find((c) => !papers.some((p) => p.classId === c.classId));
    if (empty) throw unprocessable(`Add papers for ${(empty as unknown as { class: { name: string } }).class.name} first`);
    const sheets = await missingSheets(exam);
    if (!sheets.length) throw unprocessable(exam.status === 'draft' ? 'There are no students in these classes yet' : 'Every section already has its mark sheets');
    await MarkSheet.bulkCreate(sheets);
    await exam.update({ status: 'marks_entry' });
    await audit({ action: 'exam.open', entityType: 'examination', entityId: id, summary: `${exam.name}, ${sheets.length} mark sheets` });
    return { sheets: sheets.length };
  });

export async function detail(auth: AuthContext, id: string) {
  const scope = await examScope(auth);
  const exam = found(await Examination.findOne({ where: { [Op.and]: [{ id }, ...(scope ? [scope] : [])] } as WhereOptions, include: [{ association: 'type' }, { association: 'session', attributes: ['name'] }, { association: 'gradeScale' }] }), 'Examination');
  const own = isPortal(auth) ? await ownClasses(auth) : undefined;
  const where = { examinationId: id, ...(own ? { classId: own } : {}) };
  const [classes, papers, sheets, missing] = await Promise.all([
    ExaminationClass.findAll({ where, include: [{ association: 'class', attributes: ['id', 'name', 'sortOrder'] }], order: [['class', 'sortOrder', 'ASC']] }),
    ExamPaper.findAll({ where, include: [{ model: Subject, as: 'subject', attributes: ['name', 'code'] }, { association: 'room', attributes: ['name'] }], order: [['date', 'ASC'], ['startsAt', 'ASC']] }),
    own ? [] : MarkSheet.findAll({ attributes: ['status'], where: { examinationId: id } }), own || exam.status !== 'marks_entry' ? [] : missingSheets(exam),
  ]);
  const progress = { open: 0, submitted: 0, returned: 0, approved: 0 };
  for (const s of sheets) progress[s.status]++;
  return { ...exam.get({ plain: true }), classes: classes.map((c) => (c as unknown as { class: object }).class), papers, progress: own ? null : progress, missingSheets: missing.length };
}
