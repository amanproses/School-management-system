import { Role, User, UserRole } from '../../database/models/index.ts';
import type { GridDefinition } from '../../shared/grid/grid.ts';

export const usersGrid: GridDefinition = {
  name: 'users', title: 'Users', model: User, defaultSort: 'name:asc',
  fields: {
    name: { label: 'Name', type: 'text', searchable: true },
    email: { label: 'Email', type: 'text', searchable: true },
    phone: { label: 'Phone', type: 'text', searchable: true },
    userType: { label: 'Type', type: 'enum' },
    status: { label: 'Status', type: 'enum' },
    lastLoginAt: { label: 'Last sign-in', type: 'datetime' },
    createdAt: { label: 'Created', type: 'datetime' },
  },
  enrich: async (rows) => {
    const links = await UserRole.findAll({ where: { userId: rows.map((r) => r.id as string) } });
    const roles = new Map((await Role.findAll({ where: { id: [...new Set(links.map((l) => l.roleId))] } })).map((r) => [r.id, r.name]));
    for (const row of rows) row.roles = links.filter((l) => l.userId === row.id).flatMap((l) => roles.get(l.roleId) ?? []);
  },
};
