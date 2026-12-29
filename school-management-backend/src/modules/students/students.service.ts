import { z } from 'zod';
import { inTransaction } from '../../database/connection.ts';
import { AuditLog, RefreshToken, StoredFile, Student, StudentDocument, StudentEnrollment, StudentParent, User } from '../../database/models/index.ts';
import { audit } from '../../shared/audit.ts';
import type { AuthContext } from '../../shared/auth-context.ts';
import { conflict, found, unprocessable } from '../../shared/errors.ts';
import { nextNumber } from '../../shared/numbers.ts';
import { addressFields, claimFile, dateSchema, fullName, onlySent, optionalEmail, optionalId, optionalPhone, personFields, text, today } from '../../shared/person.ts';
import { assertWithinPlan } from '../../shared/plan-limits.ts';
import { registerFileAccess } from '../files/files.service.ts';
import { guardianSchema, linkGuardian } from '../parents/parents.service.ts';
import { changePlacement, enrol } from './enrollment.service.ts';
import { findStudent, studentScope } from './student-scope.ts';

const number = z.preprocess((v) => (v === '' ? undefined : v), z.string().trim().max(30).regex(/^[\w/-]+$/, 'Use letters, numbers, / and -').optional());
const profile = { ...personFields, bloodGroup: z.preprocess((v) => (v === '' ? null : v), z.enum(['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-']).nullish()).transform((v) => v ?? null), nationality: text(60), email: optionalEmail, phone: optionalPhone, ...addressFields, photoFileId: optionalId, previousSchool: text(200), medicalNotes: text(2000) };
export const placementSchema = z.object({ sectionId: z.uuid('Choose a section'), rollNumber: text(20) });
export const updateStudentSchema = z.object(profile).partial();
export const createStudentSchema = z.object({ ...profile, admissionNumber: number, admittedOn: dateSchema().default(today), sessionId: z.uuid('Choose a session'), ...placementSchema.shape, guardian: guardianSchema });
type CreateInput = z.output<typeof createStudentSchema>;

/** Registers a student with a class and a parent. Used for direct registration and for approved applications. */
export const createStudent = (auth: AuthContext, input: CreateInput) =>
  inTransaction(async () => {
    await assertWithinPlan('students');
    await claimFile(auth, input.photoFileId, 'photo');
    const { guardian, sessionId, sectionId, rollNumber, admissionNumber, ...fields } = input;
    // Archived students keep their number, so they are included here.
    const taken = async (n: string) => Boolean(await Student.findOne({ where: { admissionNumber: n }, paranoid: false }));
    if (admissionNumber && (await taken(admissionNumber))) throw conflict(`Admission number ${admissionNumber} is already used`);
    const student = await Student.create({ ...fields, fullName: fullName(fields), admissionNumber: admissionNumber ?? (await nextNumber('admission', 'ADM', taken)) });
    await enrol(student, { sessionId, sectionId, rollNumber });
    await linkGuardian(student.id, guardian);
    await audit({ action: 'student.create', entityType: 'student', entityId: student.id, summary: student.fullName, after: student.get({ plain: true }) });
    return { id: student.id, admissionNumber: student.admissionNumber };
  });

export async function getStudent(auth: AuthContext, id: string) {
  const student = await findStudent(auth, id);
  const portal = auth.userType === 'parent' || auth.userType === 'student';
  const none = Promise.resolve([]);
  const [enrollments, parents, documents, account] = await Promise.all([
    StudentEnrollment.findAll({ where: { studentId: id }, include: [{ association: 'session' }, { association: 'class' }, { association: 'section' }], order: [[{ model: StudentEnrollment.associations.session!.target, as: 'session' }, 'startsOn', 'DESC']] }),
    portal || auth.can('parent.view') ? StudentParent.findAll({ where: { studentId: id }, include: [{ association: 'parent' }], order: [['isPrimary', 'DESC']] }) : none,
    portal || auth.can('student.documents') ? StudentDocument.findAll({ where: { studentId: id }, include: [{ association: 'file', attributes: ['originalName', 'mimeType', 'size'] }], order: [['createdAt', 'DESC']] }) : none,
    student.userId && !portal ? User.findByPk(student.userId, { attributes: ['id', 'email', 'status', 'lastLoginAt'] }) : null,
  ]);
  return { ...student.get({ plain: true }), enrollments, parents, documents, account };
}
export const updateStudent = (auth: AuthContext, id: string, input: z.output<typeof updateStudentSchema>, raw: unknown) =>
  inTransaction(async () => {
    const student = await findStudent(auth, id, true);
    await claimFile(auth, input.photoFileId, 'photo', student.photoFileId);
    const before = student.get({ plain: true });
    const changes = onlySent(input, raw);
    await student.update({ ...changes, fullName: fullName({ ...before, ...changes }) });
    await audit({ action: 'student.update', entityType: 'student', entityId: id, summary: student.fullName, before, after: student.get({ plain: true }) });
  }).then(() => getStudent(auth, id));

export const moveStudent = (auth: AuthContext, id: string, input: z.output<typeof placementSchema>) =>
  inTransaction(async () => {
    const student = await findStudent(auth, id, true);
    const { before, enrollment } = await changePlacement(student, input);
    await audit({ action: 'student.section', entityType: 'student', entityId: id, summary: student.fullName, before, after: enrollment.get({ plain: true }) });
  });

export async function closeAccount(userId: string | null) {
  if (!userId) return;
  await User.update({ status: 'inactive' }, { where: { id: userId } });
  await RefreshToken.update({ revokedAt: new Date() }, { where: { userId, revokedAt: null } });
}
export const leaveSchema = z.object({ status: z.enum(['transferred', 'withdrawn', 'graduated']), leftOn: dateSchema().default(today), reason: text(500) })
  .refine((v) => v.status === 'graduated' || v.reason, { path: ['reason'], message: 'Give a reason' });
type StudentRow = InstanceType<typeof Student>;
async function finish(student: StudentRow, status: 'transferred' | 'withdrawn' | 'graduated', leftOn: string, reason: string | null) {
  if (student.status !== 'active') throw unprocessable(`${student.fullName} is already ${student.status}`);
  if (leftOn < student.admittedOn) throw unprocessable('The leaving date cannot be before the admission date');
  if (student.currentEnrollmentId) await StudentEnrollment.update({ status, endedOn: leftOn }, { where: { id: student.currentEnrollmentId, status: 'active' } });
  await student.update({ status, leftOn, leavingReason: reason });
  await closeAccount(student.userId);
  await audit({ action: `student.${status}`, entityType: 'student', entityId: student.id, summary: student.fullName, before: { status: 'active' }, after: { status, leftOn, reason } });
}
export const leave = (auth: AuthContext, id: string, input: z.output<typeof leaveSchema>) =>
  inTransaction(async () => finish(await findStudent(auth, id, true), input.status, input.leftOn, input.reason));

export const promotionSchema = z.object({
  fromSessionId: z.uuid(), toSessionId: z.uuid(),
  students: z.array(z.object({ studentId: z.uuid(), action: z.enum(['promote', 'repeat', 'graduate']), sectionId: z.uuid().nullish(), rollNumber: text(20) })
    .refine((s) => s.action === 'graduate' || s.sectionId, { path: ['sectionId'], message: 'Choose the new section' })).min(1, 'Choose at least one student').max(200),
}).refine((v) => v.fromSessionId !== v.toSessionId, { path: ['toSessionId'], message: 'Choose a different session' })
  .refine((v) => new Set(v.students.map((s) => s.studentId)).size === v.students.length, { path: ['students'], message: 'A student is listed twice' });

/** The old enrollment is closed and a new one is added, so every past year stays on record. All students move, or none. */
export const promote = (auth: AuthContext, input: z.output<typeof promotionSchema>) =>
  inTransaction(async () => {
    const students = new Map((await Student.findAll({ where: { id: input.students.map((s) => s.studentId) }, order: [['id', 'ASC']], lock: true })).map((s) => [s.id, s]));
    for (const { studentId, action, sectionId, rollNumber } of input.students) {
      const student = found(students.get(studentId), 'Student');
      const current = found(await StudentEnrollment.findOne({ where: { studentId, sessionId: input.fromSessionId }, lock: true }), 'Enrollment');
      if (student.status !== 'active' || current.status !== 'active') throw unprocessable(`${student.fullName} is not active in the selected session`);
      if (action === 'graduate') {
        await finish(student, 'graduated', today(), null);
        continue;
      }
      await current.update({ status: action === 'promote' ? 'promoted' : 'repeated', endedOn: today() });
      const next = await enrol(student, { sessionId: input.toSessionId, sectionId: sectionId!, rollNumber });
      if (action === 'repeat' && next.classId !== current.classId) throw unprocessable(`${student.fullName} must stay in the same class to repeat the year`);
      await audit({ action: `student.${action}`, entityType: 'student', entityId: studentId, summary: student.fullName, before: { enrollment: current.id, classId: current.classId }, after: { enrollment: next.id, classId: next.classId } });
    }
    return { moved: input.students.length };
  });

export const archive = (auth: AuthContext, id: string) =>
  inTransaction(async () => {
    const student = await findStudent(auth, id, true);
    if (student.status === 'active') throw unprocessable('Transfer, withdraw or graduate the student before archiving');
    await closeAccount(student.userId);
    await student.destroy();
    await audit({ action: 'student.archive', entityType: 'student', entityId: id, summary: student.fullName });
  });

export const documentSchema = z.object({ name: z.string().trim().min(1, 'Name the document').max(100), fileId: z.uuid('Choose a file') });
export const addDocument = (auth: AuthContext, owner: { studentId: string } | { admissionId: string }, input: z.output<typeof documentSchema>) =>
  inTransaction(async () => {
    if ('studentId' in owner) await findStudent(auth, owner.studentId);
    await claimFile(auth, input.fileId, 'student_document');
    const row = await StudentDocument.create({ ...owner, ...input });
    await audit({ action: 'document.add', entityType: 'studentId' in owner ? 'student' : 'admission', entityId: Object.values(owner)[0], summary: input.name });
    return row;
  });
export const removeDocument = (auth: AuthContext, id: string) =>
  inTransaction(async () => {
    const row = found(await StudentDocument.findByPk(id), 'Document');
    if (row.studentId) await findStudent(auth, row.studentId);
    await row.destroy();
    await StoredFile.destroy({ where: { id: row.fileId } });
    await audit({ action: 'document.remove', entityType: row.studentId ? 'student' : 'admission', entityId: row.studentId ?? row.admissionId, summary: row.name });
  });
export async function activity(auth: AuthContext, id: string) {
  await findStudent(auth, id);
  return AuditLog.findAll({ where: { entityType: 'student', entityId: id }, attributes: ['id', 'action', 'summary', 'userName', 'before', 'after', 'createdAt'], order: [['createdAt', 'DESC'], ['id', 'DESC']], limit: 100 });
}

registerFileAccess('student_document', async (auth, file) => {
  const document = await StudentDocument.findOne({ where: { fileId: file.id } });
  if (!document) return false;
  if (!document.studentId) return auth.can('admission.view');
  if (auth.userType === 'staff' && !auth.can('student.documents')) return false;
  const scope = await studentScope(auth);
  return !scope || Boolean(await findStudent(auth, document.studentId).catch(() => null));
});
/** Staff see photos across the school. Parents and students see only their own. */
registerFileAccess('photo', async (auth, file) => {
  if (auth.userType === 'staff') return true;
  const student = await Student.findOne({ where: { photoFileId: file.id } });
  return Boolean(student && (await findStudent(auth, student.id).catch(() => null)));
});
