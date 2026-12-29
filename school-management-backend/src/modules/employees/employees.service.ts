import { Op } from 'sequelize';
import { z } from 'zod';
import { inTransaction } from '../../database/connection.ts';
import { AcademicSession, ClassSubject, Department, Designation, Employee, EmployeeAttendance, EmployeeDocument, EmployeeLeave, Section, StoredFile, TeacherAssignment, TimetableEntry, User } from '../../database/models/index.ts';
import { loadPermissions } from '../../middleware/authenticate.ts';
import { audit } from '../../shared/audit.ts';
import type { AuthContext } from '../../shared/auth-context.ts';
import { conflict, forbidden, found, notFound, unprocessable } from '../../shared/errors.ts';
import { amountSchema } from '../../shared/money.ts';
import { nextNumber } from '../../shared/numbers.ts';
import { addressFields, claimFile, dateSchema, fullName, onlySent, optionalEmail, optionalId, personFields, text, today, yearsAgo } from '../../shared/person.ts';
import { assertWithinPlan } from '../../shared/plan-limits.ts';
import { registerFileAccess } from '../files/files.service.ts';
import { closeAccount, type documentSchema } from '../students/students.service.ts';
import { assertAdminRemains, createAccount, grantableRoles } from '../users/users.service.ts';
import { phoneSchema } from '../users/users.validator.ts';

const profile = {
  ...personFields, dateOfBirth: personFields.dateOfBirth.refine((v) => v === null || v <= yearsAgo(18), 'Staff must be at least 18 years old'), email: optionalEmail, phone: phoneSchema, ...addressFields, photoFileId: optionalId, departmentId: optionalId, designationId: optionalId, joinedOn: dateSchema(),
  qualifications: z.array(z.object({ title: z.string().trim().min(1, 'Enter the qualification').max(120), institution: text(150), year: z.number().int().min(1950).refine((v) => v <= new Date().getUTCFullYear() + 1, 'The year is in the future').nullish() })).max(15).default([]),
  experienceYears: z.number().int().min(0).max(70).nullish().transform((v) => v ?? null), emergencyContact: text(150),
  salary: z.preprocess((v) => (v === '' ? null : v), amountSchema.nullish()).transform((v) => v ?? null),
};
export const createEmployeeSchema = z.object({
  ...profile, isTeacher: z.boolean().default(false), employeeCode: z.preprocess((v) => (v === '' ? undefined : v), z.string().trim().max(30).regex(/^[\w/-]+$/, 'Use letters, numbers, / and -').optional()),
  account: z.object({ email: z.email().max(190).transform((v) => v.toLowerCase()), roleIds: z.array(z.uuid()).min(1, 'Choose at least one role').max(10) }).optional(),
});
export const accountSchema = createEmployeeSchema.shape.account.unwrap();
export const updateEmployeeSchema = z.object({ ...profile, isTeacher: z.boolean() }).partial();
type Row = InstanceType<typeof Employee>;

/** Salary changes are recorded, but the amounts stay out of the log, which more people can read. */
const snapshot = (row: Row, salary: string | null = null) => ({ ...row.get({ plain: true }), salary });
/** People who may see teachers only are limited to them in every query. */
export const employeeScope = (auth: AuthContext) => (auth.canAny(['employee.view', 'employee.update', 'employee.create']) ? undefined : { isTeacher: true });
export const findEmployee = async (auth: AuthContext, id: string, lock = false) => found(await Employee.findOne({ where: { id, ...employeeScope(auth) }, ...(lock ? { lock: true } : {}) }), 'Employee');

async function check(auth: AuthContext, input: z.output<typeof updateEmployeeSchema>, raw: object, current?: Row) {
  if ('salary' in raw && !auth.can('employee.salary.view')) throw forbidden('You cannot set salary details');
  if (input.departmentId) found(await Department.findByPk(input.departmentId), 'Department');
  if (input.designationId) found(await Designation.findByPk(input.designationId), 'Designation');
  await claimFile(auth, input.photoFileId, 'photo', current?.photoFileId);
}
async function openAccount(auth: AuthContext, employee: Row, input: z.output<typeof accountSchema>) {
  if (!auth.can('user.manage')) throw forbidden('You cannot create user accounts');
  if (employee.userId) throw conflict('This person already has an account');
  const roles = await grantableRoles(auth, input.roleIds);
  const account = await createAccount({ name: employee.fullName, email: input.email, phone: employee.phone, userType: 'staff', roleIds: input.roleIds });
  await employee.update({ userId: account.user.id, email: employee.email ?? input.email });
  await audit({ action: 'employee.account', entityType: 'employee', entityId: employee.id, summary: employee.fullName, after: { email: input.email, roles: roles.map((r) => r.name) } });
  return account.invitation;
}
export async function createEmployee(auth: AuthContext, input: z.output<typeof createEmployeeSchema>, raw: object) {
  if (!auth.can('employee.create') && !input.isTeacher) throw forbidden('You can register teachers only');
  const { employee, invitation } = await inTransaction(async () => {
    await assertWithinPlan('staff');
    await check(auth, input, raw);
    const { account, employeeCode, ...fields } = input;
    const taken = async (code: string) => Boolean(await Employee.findOne({ where: { employeeCode: code }, paranoid: false }));
    if (employeeCode && (await taken(employeeCode))) throw conflict(`Staff code ${employeeCode} is already used`);
    const row = await Employee.create({ ...fields, fullName: fullName(fields), employeeCode: employeeCode ?? (await nextNumber('employee', 'EMP', taken)) });
    await audit({ action: 'employee.create', entityType: 'employee', entityId: row.id, summary: row.fullName, after: snapshot(row) });
    return { employee: row, invitation: account ? await openAccount(auth, row, account) : null };
  });
  return { id: employee.id, employeeCode: employee.employeeCode, invitationSent: invitation ? await invitation.send() : null };
}
export async function giveAccount(auth: AuthContext, id: string, input: z.output<typeof accountSchema>) {
  const invitation = await inTransaction(async () => {
    const row = await findEmployee(auth, id, true);
    if (row.status === 'left') throw unprocessable('This person has left the school');
    return openAccount(auth, row, input);
  });
  return { invitationSent: await invitation.send() };
}
export async function updateEmployee(auth: AuthContext, id: string, input: z.output<typeof updateEmployeeSchema>, raw: object) {
  await inTransaction(async () => {
    const row = await findEmployee(auth, id, true);
    await check(auth, input, raw, row);
    const [before, salary] = [snapshot(row, row.salary && '[hidden]'), row.salary];
    const changes = onlySent(input, raw);
    await row.update({ ...changes, fullName: fullName({ ...before, ...changes }) });
    await audit({ action: 'employee.update', entityType: 'employee', entityId: id, summary: row.fullName, before, after: snapshot(row, row.salary === salary ? row.salary && '[hidden]' : '[changed]') });
  });
  return getEmployee(auth, id);
}
async function describe(row: Row, seesSalary: boolean, seesDocuments: boolean) {
  const [assignments, documents, account, department, designation] = await Promise.all([
    TeacherAssignment.findAll({ where: { employeeId: row.id }, include: [{ association: 'session', attributes: ['name', 'isCurrent'] }, { association: 'section', attributes: ['name'], include: [{ association: 'class', attributes: ['name'] }] }, { association: 'subject', attributes: ['name'] }] }),
    seesDocuments ? EmployeeDocument.findAll({ where: { employeeId: row.id }, include: [{ association: 'file', attributes: ['originalName', 'mimeType', 'size'] }] }) : [],
    row.userId ? User.findByPk(row.userId, { attributes: ['id', 'email', 'status', 'lastLoginAt'] }) : null,
    row.departmentId ? Department.findByPk(row.departmentId) : null, row.designationId ? Designation.findByPk(row.designationId) : null,
  ]);
  const { salary, ...rest } = row.get({ plain: true });
  return { ...rest, ...(seesSalary ? { salary } : {}), departmentName: department?.name ?? null, designationName: designation?.name ?? null, assignments, documents, account };
}
export const getEmployee = async (auth: AuthContext, id: string) => describe(await findEmployee(auth, id), auth.can('employee.salary.view'), auth.can('employee.update'));
export async function getOwn(auth: AuthContext) {
  const row = await Employee.findOne({ where: { userId: auth.userId } });
  return row && describe(row, true, true);
}

export const leftSchema = z.object({ leftOn: dateSchema().default(today) });
export const markLeft = (auth: AuthContext, id: string, leftOn: string) =>
  inTransaction(async () => {
    const row = await findEmployee(auth, id, true);
    if (row.status === 'left') throw unprocessable('This person has already left');
    if (leftOn < row.joinedOn) throw unprocessable('The leaving date cannot be before the joining date');
    const current = await AcademicSession.findOne({ where: { isCurrent: true } });
    const open = current ? await TeacherAssignment.count({ where: { employeeId: id, sessionId: current.id } }) : 0;
    if (open) throw unprocessable(`Give the ${open} current teaching assignment${open > 1 ? 's' : ''} to someone else first`);
    const lessons = current ? await TimetableEntry.count({ where: { employeeId: id, sessionId: current.id } }) : 0;
    if (lessons) throw unprocessable(`Give the ${lessons} lesson${lessons > 1 ? 's' : ''} in the timetable to someone else first`);
    if (row.userId) {
      if (row.userId === auth.userId) throw unprocessable('Someone else must record that you have left');
      // Staff managers may close ordinary accounts, but not the account of someone who manages users.
      if (!auth.can('user.manage') && (await loadPermissions(row.userId)).has('user.manage')) throw forbidden('Only a user administrator can close this account');
      await assertAdminRemains(auth, row.userId);
      await closeAccount(row.userId);
    }
    await row.update({ status: 'left', leftOn });
    await EmployeeLeave.update({ status: 'cancelled' }, { where: { employeeId: id, status: 'pending' } });
    await audit({ action: 'employee.left', entityType: 'employee', entityId: id, summary: row.fullName, before: { status: 'active' }, after: { status: 'left', leftOn } });
  });
export const archive = (auth: AuthContext, id: string) =>
  inTransaction(async () => {
    const row = await findEmployee(auth, id, true);
    if (row.status !== 'left') throw unprocessable('Record that the person has left before archiving');
    await closeAccount(row.userId);
    await row.destroy();
    await audit({ action: 'employee.archive', entityType: 'employee', entityId: id, summary: row.fullName });
  });
export const addDocument = (auth: AuthContext, id: string, input: z.output<typeof documentSchema>) =>
  inTransaction(async () => {
    await findEmployee(auth, id);
    await claimFile(auth, input.fileId, 'employee_document');
    await audit({ action: 'document.add', entityType: 'employee', entityId: id, summary: input.name });
    return EmployeeDocument.create({ employeeId: id, ...input });
  });
export const removeDocument = (id: string) =>
  inTransaction(async () => {
    const row = found(await EmployeeDocument.findByPk(id), 'Document');
    await row.destroy();
    await StoredFile.destroy({ where: { id: row.fileId } });
    await audit({ action: 'document.remove', entityType: 'employee', entityId: row.employeeId, summary: row.name });
  });
registerFileAccess('employee_document', async (auth, file) => {
  const document = await EmployeeDocument.findOne({ where: { fileId: file.id } });
  if (!document) return false;
  return auth.can('employee.update') || Boolean(await Employee.findOne({ where: { id: document.employeeId, userId: auth.userId } }));
});

export const assignmentSchema = z.object({ sessionId: z.uuid('Choose a session'), sectionId: z.uuid('Choose a section'), subjectId: optionalId, employeeId: z.uuid('Choose a teacher') });
async function teacher(id: string) {
  const row = found(await Employee.findByPk(id), 'Teacher');
  if (!row.isTeacher || row.status === 'left') throw unprocessable(`${row.fullName} is not an active teacher`);
  return row;
}
export const assign = (input: z.output<typeof assignmentSchema>) =>
  inTransaction(async () => {
    const session = found(await AcademicSession.findByPk(input.sessionId), 'Academic session');
    if (session.status === 'closed') throw unprocessable('This session is closed');
    const section = found(await Section.findByPk(input.sectionId, { lock: true }), 'Section');
    const person = await teacher(input.employeeId);
    if (input.subjectId && !(await ClassSubject.findOne({ where: { classId: section.classId, subjectId: input.subjectId } }))) throw unprocessable('This subject is not taught in the class');
    const holder = await TeacherAssignment.findOne({ where: { sessionId: session.id, sectionId: section.id, subjectId: input.subjectId }, include: [{ association: 'employee', attributes: ['fullName'], paranoid: false }] });
    if (holder) throw conflict(`${(holder.get('employee') as Row).fullName} already ${input.subjectId ? 'teaches this subject in' : 'is the class teacher of'} this section`);
    const row = await TeacherAssignment.create(input);
    await audit({ action: 'teacher.assign', entityType: 'employee', entityId: person.id, summary: person.fullName, after: input });
    return row;
  });
export const reassign = (id: string, employeeId: string) =>
  inTransaction(async () => {
    const row = found(await TeacherAssignment.findByPk(id, { lock: true }), 'Assignment');
    const person = await teacher(employeeId);
    const before = row.employeeId;
    await row.update({ employeeId });
    await audit({ action: 'teacher.reassign', entityType: 'employee', entityId: employeeId, summary: person.fullName, before: { employeeId: before }, after: { employeeId } });
    return row;
  });
export const unassign = (id: string) =>
  inTransaction(async () => {
    const row = found(await TeacherAssignment.findByPk(id), 'Assignment');
    await row.destroy();
    await audit({ action: 'teacher.unassign', entityType: 'employee', entityId: row.employeeId, before: { sectionId: row.sectionId, subjectId: row.subjectId } });
  });

const time = z.preprocess((v) => (v === '' ? null : v), z.string().regex(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/, 'Enter a time').nullish()).transform((v) => (v ? v.slice(0, 5) + ':00' : null));
export const staffAttendanceSchema = z.object({
  date: dateSchema().refine((d) => d <= today(), 'Attendance cannot be marked for a future date'),
  entries: z.array(z.object({ employeeId: z.uuid(), status: z.enum(['present', 'absent', 'late', 'half_day', 'leave']), checkIn: time, checkOut: time, note: text(255) }).refine((e) => !e.checkIn || !e.checkOut || e.checkOut > e.checkIn, { path: ['checkOut'], message: 'Must be after the check-in time' })).min(1).max(500),
}).refine((v) => new Set(v.entries.map((e) => e.employeeId)).size === v.entries.length, { path: ['entries'], message: 'A person is listed twice' });
const working = (date: string) => ({ joinedOn: { [Op.lte]: date }, [Op.or]: [{ leftOn: null }, { leftOn: { [Op.gte]: date } }] });

export async function staffDay(date: string) {
  const [employees, marks] = await Promise.all([
    Employee.findAll({ where: working(date), attributes: ['id', 'fullName', 'employeeCode', 'isTeacher'], include: [{ association: 'department', attributes: ['name'] }], order: [['fullName', 'ASC']] }),
    EmployeeAttendance.findAll({ where: { date } }),
  ]);
  const byId = new Map(marks.map((m) => [m.employeeId, m]));
  return { date, rows: employees.map((e) => { const m = byId.get(e.id); return { ...e.get({ plain: true }), status: m?.status ?? null, checkIn: m?.checkIn ?? null, checkOut: m?.checkOut ?? null, note: m?.note ?? null }; }) };
}
export const markStaff = (auth: AuthContext, input: z.output<typeof staffAttendanceSchema>) =>
  inTransaction(async () => {
    const ids = input.entries.map((e) => e.employeeId);
    // Locking the people in one order makes two markers of the same day take turns.
    const people = await Employee.findAll({ where: { id: ids, ...working(input.date) }, order: [['id', 'ASC']], lock: true });
    if (people.length !== ids.length) throw notFound('Employee');
    const names = new Map(people.map((p) => [p.id, p.fullName]));
    const existing = new Map((await EmployeeAttendance.findAll({ where: { date: input.date, employeeId: ids } })).map((m) => [m.employeeId, m]));
    for (const { employeeId, ...values } of input.entries) {
      const row = existing.get(employeeId);
      if (!row) { await EmployeeAttendance.create({ employeeId, date: input.date, ...values, markedBy: auth.userId }); continue; }
      const before = row.get({ plain: true });
      await row.update({ ...values });
      if (row.status !== before.status || row.checkIn !== before.checkIn || row.checkOut !== before.checkOut || row.note !== before.note) {
        await row.update({ markedBy: auth.userId });
        await audit({ action: 'employee_attendance.change', entityType: 'employee', entityId: employeeId, summary: `${names.get(employeeId)}, ${input.date}`, before, after: row.get({ plain: true }) });
      }
    }
    await audit({ action: 'employee_attendance.mark', entityType: 'employee_attendance', summary: `${input.date}, ${ids.length} people` });
    return { saved: ids.length };
  });
