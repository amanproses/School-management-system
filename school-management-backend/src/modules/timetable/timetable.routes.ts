import { Op } from 'sequelize';
import { z } from 'zod';
import { inTransaction } from '../../database/connection.ts';
import { AcademicSession, ClassSubject, Employee, Room, Section, Subject, TeacherAssignment, TimetableEntry, TimetablePeriod } from '../../database/models/index.ts';
import { audit } from '../../shared/audit.ts';
import type { AuthContext } from '../../shared/auth-context.ts';
import { crudRoutes } from '../../shared/crud.ts';
import { conflict, found, notFound, unprocessable } from '../../shared/errors.ts';
import { createRouter, idParams } from '../../shared/http/router.ts';
import { optionalId } from '../../shared/person.ts';
import { currentSession, employeeOf, isPortal, portalPlacements } from '../students/student-scope.ts';

export const timetableRoutes = createRouter('/timetable');
const r = timetableRoutes;
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/, 'Enter a time').transform((v) => `${v.slice(0, 5)}:00`);
crudRoutes(r, {
  path: '/periods', entity: 'timetable_period', view: 'timetable.view', manage: 'timetable.manage',
  schema: z.object({ name: z.string().trim().min(1, 'Enter a name').max(60), startsAt: time, endsAt: time, isBreak: z.boolean().default(false) }),
  grid: { name: 'timetable-periods', title: 'Periods', model: TimetablePeriod, defaultSort: 'startsAt:asc', fields: { name: { label: 'Name', type: 'text', searchable: true }, startsAt: { label: 'Starts', type: 'text' }, endsAt: { label: 'Ends', type: 'text' }, isBreak: { label: 'Break', type: 'boolean' } } },
  check: async (values, current) => {
    const { startsAt, endsAt, isBreak } = { ...current, ...values } as { startsAt: string; endsAt: string; isBreak: boolean };
    if (endsAt <= startsAt) throw unprocessable('The period must end after it starts');
    const others = await TimetablePeriod.findAll({ where: current ? { id: { [Op.ne]: current.id as string } } : {}, lock: true });
    const clash = others.find((p) => startsAt < p.endsAt && p.startsAt < endsAt);
    if (clash) throw conflict(`This overlaps with ${clash.name} (${clash.startsAt.slice(0, 5)} to ${clash.endsAt.slice(0, 5)})`);
    if (current && isBreak && (await TimetableEntry.count({ where: { periodId: current.id as string } }))) throw unprocessable('Lessons are planned in this period, so it cannot become a break');
  },
});

const label = (s: InstanceType<typeof Section>) => `${(s as unknown as { class: { name: string } }).class.name} – ${s.name}`;
const include = [{ association: 'section', include: [{ association: 'class', attributes: ['name'] }], attributes: ['id', 'name'] }, { association: 'subject', attributes: ['id', 'name'] }, { association: 'employee', attributes: ['id', 'fullName'], paranoid: false }, { association: 'room', attributes: ['id', 'name'] }];
/** Whose timetables open first: the teacher's own, or the sections of a student or a parent's children. */
r.get('/mine', { access: 'school', permission: 'timetable.view' }, async ({ auth }) => {
  if (isPortal(auth)) {
    const placements = await portalPlacements(auth);
    const sections = new Map((await Section.findAll({ where: { id: placements.map((p) => p.sectionId) }, include: [{ association: 'class' }] })).map((s) => [s.id, label(s)]));
    return placements.map((p) => ({ kind: 'section', id: p.sectionId, label: auth.userType === 'parent' ? `${p.studentName}, ${sections.get(p.sectionId)}` : sections.get(p.sectionId) }));
  }
  const employee = await employeeOf(auth);
  return employee?.isTeacher && employee.status !== 'left' ? [{ kind: 'teacher', id: employee.id, label: 'My timetable' }] : [];
});
async function week(auth: AuthContext, query: { sectionId: string | null; employeeId: string | null; roomId: string | null; sessionId: string | null }) {
  const portal = isPortal(auth);
  if (portal && (!query.sectionId || !(await portalPlacements(auth)).some((p) => p.sectionId === query.sectionId))) {
    if (query.sectionId) throw notFound('Section');
    return { session: null, periods: [], entries: [] };
  }
  const session = query.sessionId && !portal ? found(await AcademicSession.findByPk(query.sessionId), 'Session') : await currentSession();
  const periods = await TimetablePeriod.findAll({ order: [['startsAt', 'ASC']] });
  const where = { ...(query.sectionId ? { sectionId: query.sectionId } : {}), ...(query.employeeId && !portal ? { employeeId: query.employeeId } : {}), ...(query.roomId && !portal ? { roomId: query.roomId } : {}) };
  const entries = session && Object.keys(where).length ? await TimetableEntry.findAll({ where: { ...where, sessionId: session.id }, include }) : [];
  return { session: session && { id: session.id, name: session.name }, periods, entries };
}
r.get('/week', { access: 'school', permission: 'timetable.view', query: z.object({ sectionId: optionalId, employeeId: optionalId, roomId: optionalId, sessionId: optionalId }) }, ({ auth, query }) => week(auth, query));

const entrySchema = z.object({ sessionId: z.uuid('Choose a session'), sectionId: z.uuid('Choose a section'), dayOfWeek: z.number().int().min(1).max(7), periodId: z.uuid('Choose a period'), subjectId: z.uuid('Choose a subject'), /** Empty means the teacher assigned to the subject in this section */ employeeId: optionalId, roomId: optionalId });
type Entry = Omit<z.output<typeof entrySchema>, 'employeeId'> & { employeeId: string };
async function assignedTeacher(v: { sessionId: string; sectionId: string; subjectId: string; employeeId: string | null }) {
  if (v.employeeId) return v.employeeId;
  const row = await TeacherAssignment.findOne({ where: { sessionId: v.sessionId, sectionId: v.sectionId, subjectId: v.subjectId } });
  if (!row) throw unprocessable('No teacher is assigned to this subject here yet. Choose a teacher.');
  return row.employeeId;
}
async function validate(v: Entry, id?: string) {
  const [session, section, period, subject, teacher, room] = await Promise.all([
    AcademicSession.findByPk(v.sessionId), Section.findByPk(v.sectionId), TimetablePeriod.findByPk(v.periodId), Subject.findByPk(v.subjectId), Employee.findByPk(v.employeeId), v.roomId ? Room.findByPk(v.roomId) : null,
  ]);
  if (found(session, 'Session').status === 'closed') throw unprocessable('This session is closed');
  if (found(period, 'Period').isBreak) throw unprocessable(`${period!.name} is a break`);
  if (!found(teacher, 'Teacher').isTeacher || teacher!.status === 'left') throw unprocessable(`${teacher!.fullName} is not an active teacher`);
  if (v.roomId) found(room, 'Room');
  if (!(await ClassSubject.findOne({ where: { classId: found(section, 'Section').classId, subjectId: found(subject, 'Subject').id } }))) throw unprocessable(`${subject!.name} is not a subject of this class`);
  const slot = { sessionId: v.sessionId, dayOfWeek: v.dayOfWeek, periodId: v.periodId, ...(id ? { id: { [Op.ne]: id } } : {}) };
  const taken = await TimetableEntry.findAll({ where: { ...slot, [Op.or]: [{ sectionId: v.sectionId }, { employeeId: v.employeeId }, ...(v.roomId ? [{ roomId: v.roomId }] : [])] }, include });
  const other = (key: 'sectionId' | 'employeeId' | 'roomId') => taken.find((t) => v[key] && t[key] === v[key]) as (InstanceType<typeof TimetableEntry> & { section: InstanceType<typeof Section>; subject: { name: string } }) | undefined;
  if (other('sectionId')) throw conflict(`This section already has ${other('sectionId')!.subject.name} in this period`);
  if (other('employeeId')) throw conflict(`${teacher!.fullName} already teaches ${label(other('employeeId')!.section)} in this period`);
  if (other('roomId')) throw conflict(`${room!.name} is already used by ${label(other('roomId')!.section)} in this period`);
}
const manage = { access: 'school', permission: 'timetable.manage' } as const;
const fresh = (id: string) => TimetableEntry.findByPk(id, { include });
r.post('/entries', { ...manage, body: entrySchema, status: 201 }, ({ body }) => inTransaction(async () => {
  const values = { ...body, employeeId: await assignedTeacher(body) };
  await validate(values);
  const row = await TimetableEntry.create(values);
  await audit({ action: 'timetable.create', entityType: 'timetable_entry', entityId: row.id, after: row.get({ plain: true }) });
  return fresh(row.id);
}));
r.patch('/entries/:id', { ...manage, params: idParams, body: entrySchema.omit({ sessionId: true, sectionId: true }).partial() }, ({ params, body, req }) => inTransaction(async () => {
  const row = found(await TimetableEntry.findByPk(params.id, { lock: true }), 'Lesson');
  const before = row.get({ plain: true });
  const sent = Object.fromEntries(Object.entries(body).filter(([k]) => k in (req.body as object))) as Partial<Entry>;
  const next = { ...before, ...sent };
  next.employeeId = await assignedTeacher(next);
  await validate(next, row.id);
  await row.update({ ...sent, employeeId: next.employeeId });
  await audit({ action: 'timetable.update', entityType: 'timetable_entry', entityId: row.id, before, after: row.get({ plain: true }) });
  return fresh(row.id);
}));
r.delete('/entries/:id', { ...manage, params: idParams }, ({ params }) => inTransaction(async () => {
  const row = found(await TimetableEntry.findByPk(params.id, { lock: true }), 'Lesson');
  await row.destroy();
  await audit({ action: 'timetable.delete', entityType: 'timetable_entry', entityId: row.id, before: row.get({ plain: true }) });
}));
