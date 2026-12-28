import { z } from 'zod';
import { inTransaction } from '../../database/connection.ts';
import { Parent, Student, StudentParent } from '../../database/models/index.ts';
import { audit } from '../../shared/audit.ts';
import { found, unprocessable } from '../../shared/errors.ts';
import { gridRoutes } from '../../shared/grid/export.ts';
import { createRouter, idParams } from '../../shared/http/router.ts';
import { onlySent } from '../../shared/person.ts';
import { emailSchema } from '../auth/auth.validator.ts';
import * as service from './parents.service.ts';

export const parentRoutes = createRouter('/parents');
const r = parentRoutes;
const view = { access: 'school', permission: ['parent.view', 'parent.manage'] } as const;
const manage = { access: 'school', permission: 'parent.manage' } as const;

gridRoutes(r, '/', {
  name: 'parents', title: 'Parents', model: Parent, defaultSort: 'name:asc', include: [{ association: 'user', attributes: ['status'] }],
  fields: {
    name: { label: 'Name', type: 'text', searchable: true }, phone: { label: 'Phone', type: 'text', searchable: true }, email: { label: 'Email', type: 'text', searchable: true }, occupation: { label: 'Occupation', type: 'text' },
    city: { label: 'City', type: 'text' }, accountStatus: { label: 'Account', type: 'enum', path: 'user.status' }, createdAt: { label: 'Added', type: 'datetime' },
  },
  enrich: async (rows) => {
    const links = await StudentParent.findAll({ where: { parentId: rows.map((x) => x.id as string) }, include: [{ association: 'student', attributes: ['fullName'] }] });
    for (const row of rows) row.children = links.filter((l) => l.parentId === row.id).flatMap((l) => (l.get('student') as { fullName: string } | null)?.fullName ?? []);
  },
}, view);
r.get('/:id', { ...view, params: idParams }, ({ params }) => service.getParent(params.id));
r.post('/', { ...manage, body: service.parentSchema, status: 201 }, ({ body }) => inTransaction(() => service.createParent(body)));
r.patch('/:id', { ...manage, params: idParams, body: service.parentSchema.partial() }, ({ params, body, req }) => inTransaction(async () => {
  const row = found(await Parent.findByPk(params.id, { lock: true }), 'Parent');
  const before = row.get({ plain: true });
  await row.update(onlySent(body, req.body));
  await audit({ action: 'parent.update', entityType: 'parent', entityId: row.id, summary: row.name, before, after: row.get({ plain: true }) });
  return service.getParent(row.id);
}));
r.delete('/:id', { ...manage, params: idParams }, ({ params }) => inTransaction(async () => {
  const row = found(await Parent.findByPk(params.id, { lock: true }), 'Parent');
  if (row.userId) throw unprocessable('This parent has a portal account. Deactivate the account instead.');
  if (await StudentParent.count({ where: { parentId: row.id } })) throw unprocessable('This parent is linked to a student. Remove the link first.');
  await row.destroy();
  await audit({ action: 'parent.delete', entityType: 'parent', entityId: row.id, summary: row.name });
}));
r.post('/:id/children', { ...manage, params: idParams, body: z.object({ studentId: z.uuid(), relation: service.relationSchema, isPrimary: z.boolean().default(false) }), status: 201 }, ({ params, body }) => inTransaction(async () => {
  found(await Parent.findByPk(params.id), 'Parent');
  found(await Student.findByPk(body.studentId), 'Student');
  return service.linkGuardian(body.studentId, { parentId: params.id, relation: body.relation, isPrimary: body.isPrimary });
}));
r.delete('/links/:id', { ...manage, params: idParams }, ({ params }) => service.unlink(params.id));
r.post('/:id/account', { ...manage, params: idParams, body: z.object({ email: emailSchema }), status: 201 }, ({ params, body }) => service.openPortalAccount('parent', params.id, body.email));
