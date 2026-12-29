import { Op } from 'sequelize';
import { z } from 'zod';
import { inTransaction } from '../../database/connection.ts';
import { AcademicSession, ClassSubject, Department, Designation, Room, SchoolClass, Section, Subject } from '../../database/models/index.ts';
import { audit } from '../../shared/audit.ts';
import { crudRoutes } from '../../shared/crud.ts';
import { found, notFound, unprocessable } from '../../shared/errors.ts';
import type { GridDefinition, GridField } from '../../shared/grid/grid.ts';
import { createRouter, idParams } from '../../shared/http/router.ts';
import { dateSchema } from '../../shared/person.ts';

const name = (max: number) => z.string().trim().min(1, 'Enter a name').max(max);
const code = z.string().trim().min(1, 'Enter a code').max(20).regex(/^[\w-]+$/, 'Use letters, numbers and hyphens').transform((v) => v.toUpperCase());
const isActive = z.boolean().default(true);
const active: GridField = { label: 'Active', type: 'boolean' };
const nameField: GridField = { label: 'Name', type: 'text', searchable: true };
const access = { view: ['academic.view', 'academic.manage'], manage: 'academic.manage' } as const;

export const academicRoutes = createRouter('/academics');
const r = academicRoutes;

const sessionGrid: GridDefinition = {
  name: 'sessions', title: 'Academic sessions', model: AcademicSession, defaultSort: 'startsOn:desc',
  fields: { name: nameField, startsOn: { label: 'Starts', type: 'date' }, endsOn: { label: 'Ends', type: 'date' }, isCurrent: { label: 'Current', type: 'boolean' }, status: { label: 'Status', type: 'enum' } },
};
crudRoutes(r, {
  path: '/sessions', entity: 'academic_session', grid: sessionGrid, ...access,
  // The transport office assigns buses for a session without seeing the rest of the academic setup.
  view: ['academic.view', 'transport.manage'],
  schema: z.object({ name: name(60), startsOn: dateSchema(), endsOn: dateSchema() }),
  check: async (values, current) => {
    const startsOn = values.startsOn ?? (current?.startsOn as string);
    const endsOn = values.endsOn ?? (current?.endsOn as string);
    if (endsOn <= startsOn) throw unprocessable('The session must end after it starts');
    if (Date.parse(endsOn) - Date.parse(startsOn) > 731 * 86_400_000) throw unprocessable('A session cannot be longer than two years');
    const overlap = await AcademicSession.findOne({ where: { startsOn: { [Op.lte]: endsOn }, endsOn: { [Op.gte]: startsOn }, ...(current ? { id: { [Op.ne]: current.id as string } } : {}) } });
    if (overlap) throw unprocessable(`These dates overlap with ${overlap.name}`);
  },
});
r.put('/sessions/:id/current', { access: 'school', permission: 'academic.manage', params: idParams }, ({ params }) =>
  inTransaction(async () => {
    // Every session row is locked in one order, so two requests cannot both choose a current session.
    const sessions = await AcademicSession.findAll({ order: [['id', 'ASC']], lock: true });
    const next = found(sessions.find((s) => s.id === params.id), 'Academic session');
    if (next.status === 'closed') throw unprocessable('A closed session cannot be made current');
    const previous = sessions.find((s) => s.isCurrent);
    if (previous?.id === next.id) return next;
    await previous?.update({ isCurrent: false });
    await next.update({ isCurrent: true });
    await audit({ action: 'academic_session.current', entityType: 'academic_session', entityId: next.id, before: { current: previous?.name ?? null }, after: { current: next.name } });
    return next;
  }));

crudRoutes(r, {
  path: '/departments', entity: 'department', ...access, schema: z.object({ name: name(100), description: z.string().trim().max(255).nullish(), isActive }),
  grid: { name: 'departments', title: 'Departments', model: Department, defaultSort: 'name:asc', fields: { name: nameField, description: { label: 'Description', type: 'text', searchable: true }, isActive: active } },
});
crudRoutes(r, {
  path: '/designations', entity: 'designation', ...access, schema: z.object({ name: name(100), isActive }),
  grid: { name: 'designations', title: 'Designations', model: Designation, defaultSort: 'name:asc', fields: { name: nameField, isActive: active } },
});
crudRoutes(r, {
  path: '/rooms', entity: 'room', ...access, schema: z.object({ name: name(60), capacity: z.number().int().min(1).max(5000).nullish(), isActive }),
  grid: { name: 'rooms', title: 'Rooms', model: Room, defaultSort: 'name:asc', fields: { name: nameField, capacity: { label: 'Capacity', type: 'number' }, isActive: active } },
});
crudRoutes(r, {
  path: '/subjects', entity: 'subject', ...access, schema: z.object({ name: name(100), code, type: z.enum(['theory', 'practical', 'both']).default('theory'), isActive }),
  grid: { name: 'subjects', title: 'Subjects', model: Subject, defaultSort: 'name:asc', fields: { name: nameField, code: { label: 'Code', type: 'text', searchable: true }, type: { label: 'Type', type: 'enum' }, isActive: active } },
});
crudRoutes(r, {
  path: '/classes', entity: 'class', ...access, schema: z.object({ name: name(60), code, sortOrder: z.number().int().min(0).max(1000).default(0), isActive }),
  grid: {
    name: 'classes', title: 'Classes', model: SchoolClass, defaultSort: 'sortOrder:asc',
    fields: { name: nameField, code: { label: 'Code', type: 'text', searchable: true }, sortOrder: { label: 'Order', type: 'number' }, isActive: active },
    enrich: async (rows) => {
      const classId = rows.map((row) => row.id as string);
      const [sections, subjects] = await Promise.all([Section.findAll({ where: { classId }, order: [['name', 'ASC']] }), ClassSubject.findAll({ where: { classId } })]);
      for (const row of rows) {
        row.sections = sections.filter((s) => s.classId === row.id).map((s) => s.name);
        row.subjectCount = subjects.filter((s) => s.classId === row.id).length;
      }
    },
  },
});
crudRoutes(r, {
  path: '/sections', entity: 'section', ...access, schema: z.object({ classId: z.uuid(), name: name(30), capacity: z.number().int().min(1).max(500).nullish(), isActive }),
  grid: {
    name: 'sections', title: 'Sections', model: Section, defaultSort: 'classOrder:asc,name:asc', include: [{ association: 'class' }],
    fields: { className: { label: 'Class', type: 'text', path: 'class.name', searchable: true }, name: { label: 'Section', type: 'text', searchable: true }, capacity: { label: 'Capacity', type: 'number' }, isActive: active, classOrder: { label: 'Class order', type: 'number', path: 'class.sortOrder' } },
    extra: (row) => ({ classId: row.classId }),
  },
  check: async (values, current) => {
    if (values.classId) found(await SchoolClass.findByPk(values.classId), 'Class');
    if (current && values.classId && values.classId !== current.classId) throw unprocessable('A section cannot move to another class');
  },
});
const viewClass = { access: 'school', permission: access.view, params: idParams } as const;
r.get('/classes/:id/subjects', viewClass, async ({ params }) => {
  found(await SchoolClass.findByPk(params.id), 'Class');
  return (await ClassSubject.findAll({ where: { classId: params.id }, include: [{ association: 'subject', attributes: ['name'] }], order: [['subject', 'name', 'ASC']] })).map((x) => ({ subjectId: x.subjectId, isElective: x.isElective, subject: x.get('subject') }));
});
r.put('/classes/:id/subjects', { ...viewClass, permission: 'academic.manage', body: z.object({ subjects: z.array(z.object({ subjectId: z.uuid(), isElective: z.boolean().default(false) })).max(60) }) }, ({ params, body }) =>
  inTransaction(async () => {
    found(await SchoolClass.findByPk(params.id, { lock: true }), 'Class');
    const wanted = new Map(body.subjects.map((s) => [s.subjectId, s.isElective]));
    if ((await Subject.count({ where: { id: [...wanted.keys()] } })) !== wanted.size) throw notFound('Subject');
    const current = await ClassSubject.findAll({ where: { classId: params.id } });
    // Rows that stay are updated in place, because later records such as marks point at them.
    for (const row of current) {
      const elective = wanted.get(row.subjectId);
      if (elective === undefined) await row.destroy();
      else await row.update({ isElective: elective });
      wanted.delete(row.subjectId);
    }
    await ClassSubject.bulkCreate([...wanted].map(([subjectId, isElective]) => ({ classId: params.id, subjectId, isElective })));
    await audit({ action: 'class.subjects', entityType: 'class', entityId: params.id, before: { subjects: current.map((s) => s.subjectId).sort() }, after: { subjects: body.subjects.map((s) => s.subjectId).sort() } });
  }));
