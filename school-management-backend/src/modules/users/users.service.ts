import { inTransaction } from '../../database/connection.ts';
import { Permission, RefreshToken, Role, RolePermission, User, UserRole } from '../../database/models/index.ts';
import { loadPermissions } from '../../middleware/authenticate.ts';
import { audit } from '../../shared/audit.ts';
import type { AuthContext, UserType } from '../../shared/auth-context.ts';
import { runAsPlatform } from '../../shared/context.ts';
import { conflict, forbidden, found, notFound, unprocessable } from '../../shared/errors.ts';
import { SCHOOL_ADMIN } from '../../shared/rbac/role-templates.ts';
import { createUserToken } from '../auth/auth.service.ts';

/** Platform context has no school filter, so platform staff are limited to platform rows here. School staff are limited by the tenant guard. */
const within = (auth: AuthContext) => (auth.userType === 'platform' ? { schoolId: null } : {});
const adminRoleCode = (auth: AuthContext) => (auth.userType === 'platform' ? 'super_admin' : SCHOOL_ADMIN);

export async function rolePermissionCodes(roleIds: string[]): Promise<Set<string>> {
  const links = await RolePermission.findAll({ where: { roleId: roleIds } });
  const rows = await Permission.findAll({ attributes: ['code'], where: { id: links.map((l) => l.permissionId) } });
  return new Set(rows.map((r) => r.code));
}

/** Roles are looked up inside the tenant context, so another school's role is simply not found. */
export async function grantableRoles(auth: AuthContext, roleIds: string[]) {
  const ids = [...new Set(roleIds)];
  const roles = await Role.findAll({ where: { id: ids, ...within(auth) } });
  if (roles.length !== ids.length) throw notFound('Role');
  if (roles.some((r) => !r.isActive)) throw unprocessable('An inactive role cannot be assigned');
  if (!auth.holdsAll(await rolePermissionCodes(ids))) throw forbidden('You cannot assign a role with permissions you do not have');
  return roles;
}

/** Stops a limited administrator from taking over an account with more power than their own. */
async function manageableUser(auth: AuthContext, id: string) {
  const user = found(await User.findOne({ where: { id, ...within(auth) } }), 'User');
  if (user.userType === 'staff' || user.userType === 'platform') {
    if (!auth.holdsAll(await loadPermissions(id))) throw forbidden('You cannot manage a user with more access than you have');
  }
  return user;
}

/** Locks the role row, so two administrators cannot remove each other at the same moment. */
export async function assertAdminRemains(auth: AuthContext, excludedUserId: string) {
  const role = found(await Role.findOne({ where: { code: adminRoleCode(auth), ...within(auth) }, lock: true }));
  const holders = await UserRole.findAll({ where: { roleId: role.id } });
  if (!holders.some((h) => h.userId === excludedUserId)) return;
  const others = holders.map((h) => h.userId).filter((id) => id !== excludedUserId);
  if ((await User.count({ where: { id: others, status: 'active' } })) === 0) throw unprocessable('At least one active administrator is required');
}

export async function createAccount(input: { name: string; email: string; phone?: string | null; userType: UserType; roleIds: string[] }) {
  if (await runAsPlatform(() => User.findOne({ where: { email: input.email } }))) throw conflict('This email address is already in use');
  const { roleIds, ...fields } = input;
  const user = await User.create({ ...fields, phone: input.phone ?? null, status: 'invited', ...(input.userType === 'platform' ? { schoolId: null } : {}) });
  await UserRole.bulkCreate([...new Set(roleIds)].map((roleId) => ({ userId: user.id, roleId })));
  const invitation = await createUserToken(user, 'activation');
  return { user, invitation };
}

export async function createUser(auth: AuthContext, input: { name: string; email: string; phone?: string | null; roleIds: string[] }) {
  const { user, invitation } = await inTransaction(async () => {
    const roles = await grantableRoles(auth, input.roleIds);
    const created = await createAccount({ ...input, userType: auth.userType === 'platform' ? 'platform' : 'staff' });
    await audit({ action: 'user.create', entityType: 'user', entityId: created.user.id, after: { name: input.name, email: input.email, roles: roles.map((r) => r.name) } });
    return created;
  });
  return { id: user.id, invitationSent: await invitation.send() };
}

export async function getUser(id: string) {
  const user = found(await User.findByPk(id, { include: [{ model: Role, as: 'roles', through: { attributes: [] } }] }), 'User');
  const { passwordHash: _hidden, ...safe } = user.get({ plain: true });
  return { ...safe, permissions: [...(await loadPermissions(id))].sort() };
}

export async function updateUser(auth: AuthContext, id: string, input: { name?: string; email?: string; phone?: string | null }) {
  await inTransaction(async () => {
    const user = await manageableUser(auth, id);
    const before = user.get({ plain: true });
    if (input.email && input.email !== user.email && (await runAsPlatform(() => User.findOne({ where: { email: input.email } }))))
      throw conflict('This email address is already in use');
    await user.update(input);
    await audit({ action: 'user.update', entityType: 'user', entityId: id, before, after: user.get({ plain: true }) });
  });
  return getUser(id);
}

export async function setRoles(auth: AuthContext, id: string, roleIds: string[]) {
  await inTransaction(async () => {
    if (id === auth.userId) throw unprocessable('You cannot change your own roles');
    const user = await manageableUser(auth, id);
    if (user.userType === 'parent' || user.userType === 'student') throw unprocessable('Parent and student access is managed from their profile');
    const roles = await grantableRoles(auth, roleIds);
    if (!roles.some((r) => r.code === adminRoleCode(auth))) await assertAdminRemains(auth, id);
    const current = await UserRole.findAll({ where: { userId: id } });
    const names = async (ids: string[]) => (await Role.findAll({ where: { id: ids } })).map((r) => r.name).sort();
    const before = await names(current.map((c) => c.roleId));
    await UserRole.destroy({ where: { userId: id } });
    await UserRole.bulkCreate(roles.map((r) => ({ userId: id, roleId: r.id })));
    await audit({ action: 'user.roles', entityType: 'user', entityId: id, before: { roles: before }, after: { roles: roles.map((r) => r.name).sort() } });
  });
  return getUser(id);
}

export async function setStatus(auth: AuthContext, id: string, status: 'active' | 'inactive') {
  await inTransaction(async () => {
    if (id === auth.userId) throw unprocessable('You cannot change your own status');
    const user = await manageableUser(auth, id);
    if (status === 'active' && !user.passwordHash) throw unprocessable('This user has not activated the account yet. Resend the invitation instead.');
    const before = user.status;
    if (status === 'inactive') {
      await assertAdminRemains(auth, id);
      await RefreshToken.update({ revokedAt: new Date() }, { where: { userId: id, revokedAt: null } });
    }
    await user.update({ status });
    await audit({ action: 'user.status', entityType: 'user', entityId: id, before: { status: before }, after: { status } });
  });
  return getUser(id);
}

export async function resendInvitation(auth: AuthContext, id: string) {
  const user = await manageableUser(auth, id);
  if (user.passwordHash) throw unprocessable('This account is already activated');
  const invitation = await inTransaction(async () => {
    if (user.status === 'inactive') await user.update({ status: 'invited' });
    return createUserToken(user, 'activation');
  });
  return { invitationSent: await invitation.send() };
}
