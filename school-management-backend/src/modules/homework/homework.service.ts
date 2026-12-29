import { Op, type WhereOptions } from 'sequelize';
import { z } from 'zod';
import { inTransaction } from '../../database/connection.ts';
import { ClassSubject, Homework, HomeworkFile, HomeworkSubmission, Section, StudentEnrollment, Subject } from '../../database/models/index.ts';
import { audit } from '../../shared/audit.ts';
import type { AuthContext } from '../../shared/auth-context.ts';
import { found, notFound, unprocessable } from '../../shared/errors.ts';
import { claimFile, dateSchema, onlySent, today } from '../../shared/person.ts';
import { registerFileAccess, type FileCategory } from '../files/files.service.ts';
import { assignmentsOf, currentSession, isPortal, portalPlacements } from '../students/student-scope.ts';

type HomeworkRow = InstanceType<typeof Homework>;
const files = { association: 'files', attributes: ['id', 'fileId'], include: [{ association: 'file', attributes: ['id', 'originalName', 'mimeType', 'size'] }] };
const NOTHING = { id: null } as unknown as WhereOptions;

/** Portal users see homework of their sections. Teachers see what they teach, and everything in a section they are class teacher of. */
export async function homeworkScope(auth: AuthContext): Promise<WhereOptions | undefined> {
  const either = (list: object[]) => (list.length ? ({ [Op.or]: list } as WhereOptions) : NOTHING);
  if (isPortal(auth)) {
    const session = await currentSession();
    return either((await portalPlacements(auth)).map((p) => ({ sessionId: session!.id, sectionId: p.sectionId, assignedOn: { [Op.lte]: today() } })));
  }
  if (auth.can('homework.view_all')) return undefined;
  return either((await assignmentsOf(auth)).map((a) => ({ sessionId: a.sessionId, sectionId: a.sectionId, ...(a.subjectId ? { subjectId: a.subjectId } : {}) })));
}
async function find(auth: AuthContext, id: string, options: object = {}) {
  const scope = await homeworkScope(auth);
  return found(await Homework.findOne({ where: { [Op.and]: [{ id }, ...(scope ? [scope] : [])] } as WhereOptions, ...options }), 'Homework');
}
/** Seeing homework as class teacher is not enough to change it. That needs the subject. */
async function assertTeaches(auth: AuthContext, target: { sessionId: string; sectionId: string; subjectId: string }) {
  if (auth.can('homework.view_all')) return;
  if (!(await assignmentsOf(auth)).some((a) => a.sessionId === target.sessionId && a.sectionId === target.sectionId && a.subjectId === target.subjectId)) throw unprocessable('You do not teach this subject in this section');
}
const fileIds = z.array(z.uuid()).max(10, 'Attach up to 10 files').default([]).refine((v) => new Set(v).size === v.length, 'A file is listed twice');
const fields = {
  title: z.string().trim().min(1, 'Enter a title').max(200), instructions: z.string().trim().max(10_000).nullish().transform((v) => v || null), assignedOn: dateSchema().default(today), dueOn: dateSchema('Choose a date'), allowLate: z.boolean().default(true),
  maxMarks: z.union([z.string(), z.number()]).nullish().transform((v) => (v === '' || v === null || v === undefined ? null : String(v))).refine((v) => v === null || (/^\d{1,4}(\.\d{1,2})?$/.test(v) && Number(v) > 0), 'Enter marks such as 20'), fileIds,
};
export const createSchema = z.object({ sectionId: z.uuid('Choose a section'), subjectId: z.uuid('Choose a subject'), ...fields }).refine((v) => v.dueOn >= v.assignedOn, { path: ['dueOn'], message: 'Must not be before the start date' });
export const updateSchema = z.object(fields).partial();

async function attach(auth: AuthContext, category: FileCategory, owner: { homeworkId: string } | { submissionId: string }, ids: string[]) {
  const current = await HomeworkFile.findAll({ where: owner });
  const kept = new Set(current.map((f) => f.fileId));
  for (const id of ids) if (!kept.has(id)) await claimFile(auth, id, category);
  await HomeworkFile.destroy({ where: { ...owner, fileId: { [Op.notIn]: ids } } });
  await HomeworkFile.bulkCreate(ids.filter((id) => !kept.has(id)).map((fileId) => ({ ...owner, fileId })));
}
/** Sections and subjects the user may set homework for. */
export async function targets(auth: AuthContext) {
  const session = await currentSession();
  if (!session || isPortal(auth)) return [];
  const own = auth.can('homework.view_all') ? null : (await assignmentsOf(auth)).filter((a) => a.subjectId);
  const sections = await Section.findAll({ where: { isActive: true, ...(own ? { id: own.map((a) => a.sectionId) } : {}) }, include: [{ association: 'class', include: [{ association: 'classSubjects', include: [{ association: 'subject' }] }] }], order: [['class', 'sortOrder', 'ASC'], ['name', 'ASC']] });
  return sections.map((s) => {
    const cls = (s as unknown as { class: { name: string; classSubjects: { subject: { id: string; name: string } }[] } }).class;
    return { id: s.id, label: `${cls.name} – ${s.name}`, subjects: cls.classSubjects.map((x) => ({ id: x.subject.id, name: x.subject.name })).filter((x) => !own || own.some((a) => a.sectionId === s.id && a.subjectId === x.id)) };
  });
}
export const create = (auth: AuthContext, { fileIds: ids, ...input }: z.output<typeof createSchema>) =>
  inTransaction(async () => {
    const session = found(await currentSession(), 'Current session');
    const section = found(await Section.findByPk(input.sectionId), 'Section');
    const subject = found(await Subject.findByPk(input.subjectId), 'Subject');
    await assertTeaches(auth, { ...input, sessionId: session.id });
    if (!(await ClassSubject.findOne({ where: { classId: section.classId, subjectId: subject.id } }))) throw unprocessable(`${subject.name} is not a subject of this class`);
    if (input.dueOn < today()) throw unprocessable('The due date has already passed');
    const row = await Homework.create({ ...input, sessionId: session.id, createdBy: auth.userId });
    await attach(auth, 'homework', { homeworkId: row.id }, ids);
    await audit({ action: 'homework.create', entityType: 'homework', entityId: row.id, summary: row.title });
    return row;
  });
export const update = (auth: AuthContext, id: string, body: z.output<typeof updateSchema>, raw: object) =>
  inTransaction(async () => {
    const row = await find(auth, id, { lock: true });
    await assertTeaches(auth, row);
    const before = row.get({ plain: true });
    const { fileIds: ids, ...values } = onlySent(body, raw);
    if ((values.dueOn ?? row.dueOn) < (values.assignedOn ?? row.assignedOn)) throw unprocessable('The due date must not be before the start date');
    if (values.maxMarks !== undefined && Number(values.maxMarks) !== Number(row.maxMarks) && (await HomeworkSubmission.count({ where: { homeworkId: id, status: 'graded' } }))) throw unprocessable('Marks were already given, so the maximum cannot change');
    await row.update(values);
    if (ids) await attach(auth, 'homework', { homeworkId: id }, ids);
    await audit({ action: 'homework.update', entityType: 'homework', entityId: id, before, after: row.get({ plain: true }) });
    return row;
  });
export const remove = (auth: AuthContext, id: string) =>
  inTransaction(async () => {
    const row = await find(auth, id, { lock: true });
    await assertTeaches(auth, row);
    await row.destroy();
    await audit({ action: 'homework.delete', entityType: 'homework', entityId: id, summary: row.title });
  });

const roster = (row: HomeworkRow, studentIds?: string[]) => StudentEnrollment.findAll({ where: { sessionId: row.sessionId, sectionId: row.sectionId, status: 'active', ...(studentIds ? { studentId: studentIds } : {}) }, include: [{ association: 'student', attributes: ['id', 'fullName'], required: true }] });
/** Staff get every student of the section. A student or parent gets only their own rows. */
export async function detail(auth: AuthContext, id: string) {
  const row = await find(auth, id, { include: [files, { association: 'section', include: [{ association: 'class' }] }, { association: 'subject' }, { association: 'creator', attributes: ['name'] }] });
  const own = isPortal(auth) ? (await portalPlacements(auth)).filter((p) => p.sectionId === row.sectionId).map((p) => p.studentId) : undefined;
  const [students, submissions] = await Promise.all([roster(row, own), HomeworkSubmission.findAll({ where: { homeworkId: id, ...(own ? { studentId: own } : {}) }, include: [files] })]);
  const canManage = !own && (await assertTeaches(auth, row).then(() => true, () => false));
  const work = students.map((e) => {
    const student = (e as unknown as { student: { id: string; fullName: string } }).student;
    return { studentId: student.id, fullName: student.fullName, rollNumber: e.rollNumber, submission: submissions.find((s) => s.studentId === student.id) ?? null };
  });
  return { ...row.get({ plain: true }), canManage: canManage && auth.can('homework.create'), canGrade: canManage && auth.can('homework.grade'), work: work.sort((a, b) => a.fullName.localeCompare(b.fullName)) };
}
export const submitSchema = z.object({ answer: z.string().trim().max(20_000).nullish().transform((v) => v || null), fileIds }).refine((v) => v.answer || v.fileIds.length, { path: ['answer'], message: 'Write an answer or attach a file' });
export const submit = (auth: AuthContext, id: string, { answer, fileIds: ids }: z.output<typeof submitSchema>) =>
  inTransaction(async () => {
    const row = await find(auth, id, { lock: true });
    if (auth.userType !== 'student') throw notFound('Homework');
    const place = found((await portalPlacements(auth)).find((p) => p.sectionId === row.sectionId), 'Homework');
    const existing = await HomeworkSubmission.findOne({ where: { homeworkId: id, studentId: place.studentId }, lock: true });
    if (existing?.status === 'graded') throw unprocessable('This work was already graded');
    const isLate = today() > row.dueOn;
    // Work that a teacher returned may be sent again after the deadline.
    if (isLate && !row.allowLate && existing?.status !== 'returned') throw unprocessable('The deadline has passed');
    const values = { answer, isLate, status: 'submitted' as const, submittedAt: new Date() };
    const submission = existing ? await existing.update(values) : await HomeworkSubmission.create({ ...values, homeworkId: id, studentId: place.studentId });
    await attach(auth, 'submission', { submissionId: submission.id }, ids);
    await audit({ action: 'homework.submit', entityType: 'homework', entityId: id, summary: row.title });
    return submission;
  });
export const reviewSchema = z.object({ status: z.enum(['graded', 'returned']), marks: z.union([z.string(), z.number()]).nullish().transform((v) => (v === '' || v === null || v === undefined ? null : String(v))).refine((v) => v === null || /^\d{1,4}(\.\d{1,2})?$/.test(v), 'Enter marks such as 18.5'), feedback: z.string().trim().max(2000).nullish().transform((v) => v || null) })
  .refine((v) => v.status === 'graded' || v.feedback, { path: ['feedback'], message: 'Say what should change' });
export const review = (auth: AuthContext, submissionId: string, input: z.output<typeof reviewSchema>) =>
  inTransaction(async () => {
    const { homeworkId } = found(await HomeworkSubmission.findByPk(submissionId), 'Submission');
    // Homework first, then the submission: the same order as when a student submits, so the two never wait for each other.
    const row = await find(auth, homeworkId, { lock: true });
    const submission = found(await HomeworkSubmission.findByPk(submissionId, { lock: true }), 'Submission');
    await assertTeaches(auth, row);
    const marks = input.status === 'graded' ? input.marks : null;
    if (marks !== null && row.maxMarks === null) throw unprocessable('This homework has no marks. Give feedback instead.');
    if (marks !== null && Number(marks) > Number(row.maxMarks)) throw unprocessable(`Marks cannot be more than ${Number(row.maxMarks)}`);
    if (input.status === 'graded' && row.maxMarks !== null && marks === null) throw unprocessable('Enter the marks');
    const before = submission.get({ plain: true });
    await submission.update({ status: input.status, marks, feedback: input.feedback, reviewedBy: auth.userId, reviewedAt: new Date() });
    await audit({ action: `homework.${input.status}`, entityType: 'homework_submission', entityId: submissionId, summary: row.title, before, after: submission.get({ plain: true }) });
    return submission;
  });

registerFileAccess('homework', async (auth, file) => {
  const link = await HomeworkFile.findOne({ where: { fileId: file.id } });
  return Boolean(link?.homeworkId && auth.can('homework.view') && (await find(auth, link.homeworkId).catch(() => null)));
});
registerFileAccess('submission', async (auth, file) => {
  const link = await HomeworkFile.findOne({ where: { fileId: file.id } });
  const submission = link?.submissionId ? await HomeworkSubmission.findByPk(link.submissionId) : null;
  if (!submission || !auth.can('homework.view') || !(await find(auth, submission.homeworkId).catch(() => null))) return false;
  return !isPortal(auth) || (await portalPlacements(auth)).some((p) => p.studentId === submission.studentId);
});
