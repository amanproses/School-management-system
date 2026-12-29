import { z } from 'zod';
import { School } from '../../database/models/index.ts';
import { audit } from '../../shared/audit.ts';
import { requireSchoolId } from '../../shared/context.ts';
import { forbidden, found } from '../../shared/errors.ts';
import { createRouter } from '../../shared/http/router.ts';
import { today } from '../../shared/person.ts';
import { REPORT_FORMATS, sendReport } from './reports.files.ts';
import * as reports from './reports.service.ts';

export const reportRoutes = createRouter('/reports');
const r = reportRoutes;

r.get('/overview', { access: 'school-member', reason: 'Dashboard summary returns only metrics allowed by the caller permissions' }, ({ auth }) => reports.overview(auth));
r.get('/academic', { access: 'school', permission: 'reports.view' }, () => reports.academicReport());
r.get('/financial', { access: 'school', permission: 'reports.financial' }, () => reports.financialReport());
r.get('/administrative', { access: 'school', permission: 'reports.administrative' }, () => reports.administrativeReport());
const permissionFor = { academic: 'reports.view', financial: 'reports.financial', administrative: 'reports.administrative' } as const;
r.get('/export', { access: 'school', permission: 'reports.export', query: z.object({ type: z.enum(reports.REPORT_TYPES), format: z.enum(REPORT_FORMATS).default('csv') }) }, async ({ auth, query: { type, format }, res }) => {
  if (!auth.can(permissionFor[type])) throw forbidden('You do not have permission to export this report');
  const [school, tables] = [found(await School.findByPk(requireSchoolId(), { attributes: ['name'] }), 'School'), await reports.reportTables(type)];
  await audit({ action: 'export', entityType: 'report', summary: `${type}, ${format.toUpperCase()}` });
  await sendReport(format, { school: school.name, title: `${type.replace(/^./, (m) => m.toUpperCase())} report`, date: today(), tables }, `${type}-report`, res);
});
