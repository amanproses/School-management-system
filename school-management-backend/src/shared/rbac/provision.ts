import { Permission, Role, RolePermission } from '../../database/models/index.ts';
import { inTransaction } from '../../database/connection.ts';
import { runAsPlatform, runAsSchool } from '../context.ts';
import { permissionCatalogue, platformPermissions } from './catalogue.ts';
import { roleTemplates } from './role-templates.ts';

export async function permissionIds(): Promise<Map<string, string>> {
  const rows = await Permission.findAll({ attributes: ['id', 'code'] });
  return new Map(rows.map((r) => [r.code, r.id]));
}

/** Adds new catalogue entries and refreshes descriptions. Safe to run on every deploy. */
export async function syncPermissions() {
  const existing = new Map((await Permission.findAll()).map((p) => [p.code, p]));
  for (const entry of permissionCatalogue) {
    const row = existing.get(entry.code);
    if (row) await row.update(entry);
    else await Permission.create(entry);
  }
}

export const syncPlatformRole = () =>
  runAsPlatform(() =>
    inTransaction(async () => {
      const [role] = await Role.findOrCreate({
        where: { code: 'super_admin', schoolId: null },
        defaults: { code: 'super_admin', name: 'Super Admin', description: 'Full platform access', isSystem: true, isActive: true, schoolId: null },
      });
      const ids = await permissionIds();
      const held = new Set((await RolePermission.findAll({ where: { roleId: role.id } })).map((r) => r.permissionId));
      const missing = platformPermissions.map((code) => ids.get(code)!).filter((id) => !held.has(id));
      await RolePermission.bulkCreate(missing.map((permissionId) => ({ roleId: role.id, permissionId })));
      return role;
    }),
  );

/** Gives a new school its own copy of every role template. */
export const provisionSchoolRoles = (schoolId: string) =>
  runAsSchool(schoolId, async () => {
    const ids = await permissionIds();
    const roles = await Role.bulkCreate(
      roleTemplates.map(({ code, name, description }) => ({ code, name, description, isSystem: true, isActive: true })),
    );
    await RolePermission.bulkCreate(
      roles.flatMap((role) =>
        roleTemplates.find((t) => t.code === role.code)!.permissions.map((code) => ({ roleId: role.id, permissionId: ids.get(code)! })),
      ),
    );
    return new Map(roles.map((r) => [r.code, r]));
  });
