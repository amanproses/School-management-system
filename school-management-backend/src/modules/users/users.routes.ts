import { gridRoutes } from '../../shared/grid/export.ts';
import { createRouter, idParams } from '../../shared/http/router.ts';
import { usersGrid } from './users.grid.ts';
import * as service from './users.service.ts';
import * as v from './users.validator.ts';

export const userRoutes = createRouter('/users');
const r = userRoutes;
const view = { access: 'school', permission: 'user.view' } as const;
const manage = { access: 'school', permission: 'user.manage' } as const;

gridRoutes(r, '/', usersGrid, view);
r.post('/', { ...manage, body: v.createUserSchema, status: 201 }, ({ auth, body }) => service.createUser(auth, body));
r.get('/:id', { ...view, params: idParams }, ({ params }) => service.getUser(params.id));
r.patch('/:id', { ...manage, params: idParams, body: v.updateUserSchema }, ({ auth, params, body }) => service.updateUser(auth, params.id, body));
r.put('/:id/roles', { ...manage, params: idParams, body: v.userRolesSchema }, ({ auth, params, body }) => service.setRoles(auth, params.id, body.roleIds));
r.put('/:id/status', { ...manage, params: idParams, body: v.userStatusSchema }, ({ auth, params, body }) => service.setStatus(auth, params.id, body.status));
r.post('/:id/invitation', { ...manage, params: idParams }, ({ auth, params }) => service.resendInvitation(auth, params.id));
