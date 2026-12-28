import { z } from 'zod';
import { gridRoutes } from '../../shared/grid/export.ts';
import { createRouter, idParams } from '../../shared/http/router.ts';
import * as service from './roles.service.ts';

const roleSchema = z.object({
  name: z.string().trim().min(2).max(100), description: z.string().trim().max(255).nullish(), permissions: z.array(z.string().max(80)).max(200),
});
export const roleRoutes = createRouter('/roles');
const r = roleRoutes;
const view = { access: 'school', permission: 'role.view' } as const;
const manage = { access: 'school', permission: 'role.manage' } as const;

gridRoutes(r, '/', service.rolesGrid, { access: 'school', permission: ['role.view', 'user.manage'] });
r.get('/permissions', view, () => service.listPermissions());
r.post('/', { ...manage, body: roleSchema, status: 201 }, ({ auth, body }) => service.createRole(auth, body));
r.get('/:id', { ...view, params: idParams }, ({ params }) => service.getRole(params.id));
r.patch('/:id', { ...manage, params: idParams, body: roleSchema.partial() }, ({ auth, params, body }) => service.updateRole(auth, params.id, body));
r.put('/:id/status', { ...manage, params: idParams, body: z.object({ isActive: z.boolean() }) }, ({ auth, params, body }) => service.setRoleActive(auth, params.id, body.isActive));
r.delete('/:id', { ...manage, params: idParams }, ({ params }) => service.deleteRole(params.id));
