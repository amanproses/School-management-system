import { inTransaction } from '../../database/connection.ts';
import { Permission, Role, RolePermission, UserRole } from '../../database/models/index.ts';
import { audit } from '../../shared/audit.ts';
import type { AuthContext } from '../../shared/auth-context.ts';
import { badRequest, conflict, forbidden, found, unprocessable } from '../../shared/errors.ts';
import type { GridDefinition } from '../../shared/grid/grid.ts';
import { permissionCatalogue } from '../../shared/rbac/catalogue.ts';
import { SCHOOL_ADMIN } from '../../shared/rbac/role-templates.ts';
import { uuid } from '../../shared/uuid.ts';
import { rolePermissionCodes } from '../users/users.service.ts';

export const rolesGrid: GridDefinition = {
  name: 'roles', title: 'Roles', model: Role, defaultSort: 'name:asc',
  fields: {
    name: { label: 'Role', type: 'text', searchable: true },
    description: { label: 'Description', type: 'text', searchable: true },
    isSystem: { label: 'Built in', type: 'boolean' },
    isActive: { label: 'Active', type: 'boolean' },
    createdAt: { label: 'Created', type: 'datetime' },
  },
  extra: (row) => ({ code: row.code }),
  enrich: async (rows) => {
    const roleId = rows.map((r) => r.id as string);
    const [users, permissions] = await Promise.all([UserRole.findAll({ where: { roleId } }), RolePermission.findAll({ where: { roleId } })]);
    for (const row of rows) {
      row.userCount = users.filter((u) => u.roleId === row.id).length;
      row.permissionCount = permissions.filter((p) => p.roleId === row.id).length;
    }
  },
};
interface RoleInput { name: string; description?: string | null; permissions: string[] }

export const listPermissions = () => permissionCatalogue.filter((p) => p.scope === 'school');

export async function getRole(id: string) {
  const role = found(await Role.findByPk(id), 'Role');
  return { ...role.get({ plain: true }), permissions: [...(await rolePermissionCodes([id]))].sort() };
}

async function resolvePermissions(auth: AuthContext, codes: string[]) {
  const wanted = [...new Set(codes)];
  const rows = await Permission.findAll({ where: { code: wanted, scope: 'school' } });
  if (rows.length !== wanted.length) throw badRequest('Unknown permission in the list');
  if (!auth.holdsAll(wanted)) throw forbidden('You cannot grant permissions you do not have');
  return rows;
}

export async function createRole(auth: AuthContext, input: RoleInput) {
  const id = await inTransaction(async () => {
    const permissions = await resolvePermissions(auth, input.permissions);
    if (await Role.findOne({ where: { name: input.name } })) throw conflict('A role with this name already exists');
    const role = await Role.create({ name: input.name, description: input.description ?? null, code: `custom_${uuid()}`, isSystem: false });
    await RolePermission.bulkCreate(permissions.map((p) => ({ roleId: role.id, permissionId: p.id })));
    await audit({ action: 'role.create', entityType: 'role', entityId: role.id, after: { name: input.name, permissions: [...input.permissions].sort() } });
    return role.id;
  });
  return getRole(id);
}

export async function updateRole(auth: AuthContext, id: string, input: Partial<RoleInput>) {
  await inTransaction(async () => {
    const role = found(await Role.findByPk(id, { lock: true }), 'Role');
    if (role.code === SCHOOL_ADMIN) throw unprocessable('The School Admin role cannot be changed');
    if (role.isSystem && input.name && input.name !== role.name) throw unprocessable('Built-in roles cannot be renamed');
    if (input.name && input.name !== role.name && (await Role.findOne({ where: { name: input.name } }))) throw conflict('A role with this name already exists');
    const held = [...(await rolePermissionCodes([id]))].sort();
    const before = { name: role.name, description: role.description, permissions: held };
    if (input.permissions) {
      // Only the difference is checked, so built-in portal permissions the editor lacks can stay in place.
      const next = new Set(input.permissions);
      const added = input.permissions.filter((p) => !held.includes(p));
      const removed = held.filter((p) => !next.has(p));
      const addedRows = await resolvePermissions(auth, added);
      if (!auth.holdsAll(removed)) throw forbidden('You cannot remove permissions you do not have');
      const removedRows = await Permission.findAll({ where: { code: removed } });
      await RolePermission.destroy({ where: { roleId: id, permissionId: removedRows.map((p) => p.id) } });
      await RolePermission.bulkCreate(addedRows.map((p) => ({ roleId: id, permissionId: p.id })));
    }
    await role.update({ name: input.name ?? role.name, description: input.description === undefined ? role.description : input.description });
    await audit({
      action: 'role.update', entityType: 'role', entityId: id, before,
      after: { name: role.name, description: role.description, permissions: input.permissions ? [...new Set(input.permissions)].sort() : held },
    });
  });
  return getRole(id);
}

export async function setRoleActive(auth: AuthContext, id: string, isActive: boolean) {
  await inTransaction(async () => {
    const role = found(await Role.findByPk(id, { lock: true }), 'Role');
    if (role.code === SCHOOL_ADMIN) throw unprocessable('The School Admin role cannot be deactivated');
    if (!isActive && (await UserRole.count({ where: { roleId: id, userId: auth.userId } }))) throw unprocessable('You cannot deactivate a role you hold');
    const before = role.isActive;
    await role.update({ isActive });
    await audit({ action: 'role.status', entityType: 'role', entityId: id, before: { isActive: before }, after: { isActive } });
  });
  return getRole(id);
}

export async function deleteRole(id: string) {
  await inTransaction(async () => {
    const role = found(await Role.findByPk(id, { lock: true }), 'Role');
    if (role.isSystem) throw unprocessable('Built-in roles cannot be deleted. Deactivate the role instead.');
    if (await UserRole.count({ where: { roleId: id } })) throw conflict('This role is assigned to users. Move them to another role first.');
    await role.destroy();
    await audit({ action: 'role.delete', entityType: 'role', entityId: id, before: { name: role.name } });
  });
}
