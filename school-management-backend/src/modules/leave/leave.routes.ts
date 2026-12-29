import { Op } from 'sequelize';
import { z } from 'zod';
import { inTransaction } from '../../database/connection.ts';
import { Employee, EmployeeAttendance, EmployeeLeave, LeaveType } from '../../database/models/index.ts';
import { audit } from '../../shared/audit.ts';
import type { AuthContext } from '../../shared/auth-context.ts';
import { crudRoutes } from '../../shared/crud.ts';
import { conflict, forbidden, found, unprocessable } from '../../shared/errors.ts';
import { gridRoutes } from '../../shared/grid/export.ts';
import { createRouter, idParams } from '../../shared/http/router.ts';
import { dateSchema, text } from '../../shared/person.ts';

export const leaveRoutes = createRouter('/leave');
const r = leaveRoutes;
crudRoutes(r, {
  path: '/types', entity: 'leave_type', view: ['leave.apply', 'leave.view', 'leave.approve'], manage: 'leave.approve',
  schema: z.object({ name: z.string().trim().min(1, 'Enter a name').max(60), daysPerYear: z.number().int().min(1).max(366).nullish(), isPaid: z.boolean().default(true), isActive: z.boolean().default(true) }),
  grid: { name: 'leave-types', title: 'Leave types', model: LeaveType, defaultSort: 'name:asc', fields: { name: { label: 'Name', type: 'text', searchable: true }, daysPerYear: { label: 'Days a year', type: 'number' }, isPaid: { label: 'Paid', type: 'boolean' }, isActive: { label: 'Active', type: 'boolean' } } },
});
const own = async (auth: AuthContext) => found(await Employee.findOne({ where: { userId: auth.userId } }), 'Staff record');
const DAY = 86_400_000;
const parse = (d: string) => Date.parse(`${d}T00:00:00Z`);
const daysBetween = (a: string, b: string) => Math.round((parse(b) - parse(a)) / DAY) + 1;

/** Leave counts against the year it starts in. */
async function remaining(employeeId: string, type: InstanceType<typeof LeaveType>, year: string, status: ('approved' | 'pending')[]) {
  if (!type.daysPerYear) return null;
  const taken = await EmployeeLeave.findAll({ where: { employeeId, leaveTypeId: type.id, status, startsOn: { [Op.between]: [`${year}-01-01`, `${year}-12-31`] } } });
  return type.daysPerYear - taken.reduce((n, l) => n + l.days, 0);
}
gridRoutes(r, '/', {
  name: 'leave', title: 'Leave requests', model: EmployeeLeave, defaultSort: 'startsOn:desc', include: [{ association: 'employee' }, { association: 'leaveType' }],
  fields: {
    employeeName: { label: 'Name', type: 'text', path: 'employee.fullName', searchable: true }, leaveTypeName: { label: 'Type', type: 'text', path: 'leaveType.name' }, startsOn: { label: 'From', type: 'date' }, endsOn: { label: 'To', type: 'date' }, days: { label: 'Days', type: 'number' },
    reason: { label: 'Reason', type: 'text', searchable: true }, status: { label: 'Status', type: 'enum' }, reviewNote: { label: 'Review note', type: 'text' }, createdAt: { label: 'Requested', type: 'datetime' },
  },
  extra: (row) => ({ employeeId: row.employeeId }),
}, { access: 'school', permission: ['leave.apply', 'leave.view'], scope: async (auth) => (auth.can('leave.view') ? undefined : { employeeId: (await Employee.findOne({ where: { userId: auth.userId } }))?.id ?? null }) });
r.get('/balance', { access: 'school', permission: 'leave.apply' }, async ({ auth }) => {
  const employee = await Employee.findOne({ where: { userId: auth.userId } });
  if (!employee) return { registered: false, employeeId: null, types: [] };
  const types = await LeaveType.findAll({ where: { isActive: true }, order: [['name', 'ASC']] });
  const year = String(new Date().getUTCFullYear());
  return { registered: true, employeeId: employee.id, types: await Promise.all(types.map(async (t) => ({ id: t.id, name: t.name, daysPerYear: t.daysPerYear, remaining: await remaining(employee.id, t, year, ['approved', 'pending']) }))) };
});
const applySchema = z.object({ leaveTypeId: z.uuid('Choose a leave type'), startsOn: dateSchema(), endsOn: dateSchema(), reason: z.string().trim().min(3, 'Give a reason').max(500) })
  .refine((v) => v.endsOn >= v.startsOn, { path: ['endsOn'], message: 'Must not be before the first day' }).refine((v) => daysBetween(v.startsOn, v.endsOn) <= 366, { path: ['endsOn'], message: 'Leave cannot be longer than a year' });
r.post('/', { access: 'school', permission: 'leave.apply', body: applySchema, status: 201 }, ({ auth, body }) => inTransaction(async () => {
  const employee = found(await Employee.findByPk((await own(auth)).id, { lock: true }));
  const type = found(await LeaveType.findOne({ where: { id: body.leaveTypeId, isActive: true } }), 'Leave type');
  if (await EmployeeLeave.findOne({ where: { employeeId: employee.id, status: ['pending', 'approved'], startsOn: { [Op.lte]: body.endsOn }, endsOn: { [Op.gte]: body.startsOn } } })) throw conflict('You already have leave in these dates');
  const days = daysBetween(body.startsOn, body.endsOn);
  const left = await remaining(employee.id, type, body.startsOn.slice(0, 4), ['approved', 'pending']);
  if (left !== null && days > left) throw unprocessable(`You have ${Math.max(0, left)} days of ${type.name} left, and this request needs ${days}`);
  const row = await EmployeeLeave.create({ ...body, employeeId: employee.id, days });
  await audit({ action: 'leave.apply', entityType: 'leave', entityId: row.id, summary: employee.fullName, after: { ...body, days } });
  return row;
}));
r.post('/:id/review', { access: 'school', permission: 'leave.approve', params: idParams, body: z.object({ status: z.enum(['approved', 'rejected']), note: text(500) }).refine((v) => v.status === 'approved' || v.note, { path: ['note'], message: 'Give a reason' }) }, ({ auth, params, body }) => inTransaction(async () => {
  const request = found(await EmployeeLeave.findByPk(params.id), 'Leave request');
  const employee = found(await Employee.findByPk(request.employeeId, { lock: true, paranoid: false }));
  const row = found(await EmployeeLeave.findByPk(params.id, { lock: true }));
  if (employee.userId === auth.userId) throw forbidden('Someone else must review your own leave');
  if (row.status !== 'pending') throw unprocessable(`This request was already ${row.status}`);
  await row.update({ status: body.status, reviewNote: body.note, reviewedBy: auth.userId, reviewedAt: new Date() });
  if (body.status === 'approved') {
    const dates = Array.from({ length: row.days }, (_, i) => new Date(parse(row.startsOn) + i * DAY).toISOString().slice(0, 10));
    const marked = new Set((await EmployeeAttendance.findAll({ where: { employeeId: row.employeeId, date: dates } })).map((a) => a.date));
    // Days that were already marked by hand are left as they are.
    await EmployeeAttendance.bulkCreate(dates.filter((d) => !marked.has(d)).map((date) => ({ employeeId: row.employeeId, date, status: 'leave' as const, note: 'Approved leave', markedBy: auth.userId })));
  }
  await audit({ action: `leave.${body.status}`, entityType: 'leave', entityId: row.id, summary: employee.fullName, before: { status: 'pending' }, after: { status: body.status, note: body.note } });
  return { status: row.status };
}));
r.post('/:id/cancel', { access: 'school', permission: 'leave.apply', params: idParams }, ({ auth, params }) => inTransaction(async () => {
  const row = found(await EmployeeLeave.findOne({ where: { id: params.id, employeeId: (await own(auth)).id }, lock: true }), 'Leave request');
  if (row.status !== 'pending') throw unprocessable('Only a pending request can be cancelled');
  await row.update({ status: 'cancelled' });
  await audit({ action: 'leave.cancel', entityType: 'leave', entityId: row.id, before: { status: 'pending' }, after: { status: 'cancelled' } });
}));
