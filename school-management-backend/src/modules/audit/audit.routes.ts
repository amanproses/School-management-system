import { AuditLog, User } from '../../database/models/index.ts';
import { gridRoutes } from '../../shared/grid/export.ts';
import type { GridDefinition } from '../../shared/grid/grid.ts';
import { createRouter } from '../../shared/http/router.ts';

export const auditGrid: GridDefinition = {
  name: 'audit-logs', title: 'Audit log', model: AuditLog, defaultSort: 'createdAt:desc',
  fields: {
    createdAt: { label: 'When', type: 'datetime' },
    userName: { label: 'User', type: 'text' },
    action: { label: 'Action', type: 'text', searchable: true },
    entityType: { label: 'Record type', type: 'text', searchable: true },
    entityId: { label: 'Record ID', type: 'text', searchable: true },
    summary: { label: 'Summary', type: 'text', searchable: true },
    ip: { label: 'IP address', type: 'text' },
  },
  extra: (row) => ({ before: row.before, after: row.after, userId: row.userId }),
  enrich: async (rows) => {
    const names = new Map((await User.findAll({ attributes: ['id', 'name'], where: { id: rows.flatMap((r) => (r.userId as string) ?? []) } })).map((u) => [u.id, u.name]));
    for (const row of rows) row.userName ??= names.get(row.userId as string) ?? 'System';
  },
};
export const auditRoutes = createRouter('/audit-logs');
gridRoutes(auditRoutes, '/', auditGrid, { access: 'school', permission: 'audit.view' });
