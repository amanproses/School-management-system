import { z } from 'zod';
import { forbidden } from '../../shared/errors.ts';
import { createRouter } from '../../shared/http/router.ts';
import * as reports from './reports.service.ts';

export const reportRoutes = createRouter('/reports');
const r = reportRoutes;

r.get('/overview', { access: 'school-member', reason: 'Dashboard summary returns only metrics allowed by the caller permissions' }, ({ auth }) => reports.overview(auth));
r.get('/academic', { access: 'school', permission: 'reports.view' }, () => reports.academicReport());
r.get('/financial', { access: 'school', permission: 'reports.financial' }, () => reports.financialReport());
r.get('/administrative', { access: 'school', permission: 'reports.administrative' }, () => reports.administrativeReport());
r.get('/export', { access: 'school', permission: 'reports.export', query: z.object({ type: z.enum(['academic', 'financial', 'administrative']) }) }, async ({ auth, query, res }) => {
  let csv: string;
  if (query.type === 'academic' && auth.can('reports.view')) {
    const data = await reports.academicReport();
    csv = reports.toCsv(['Class', 'Marked', 'Present', 'Absent', 'Late', 'Rate %'], data.attendanceByClass.map((x) => [x.className, x.marked, x.present, x.absent, x.late, x.rate]));
  } else if (query.type === 'financial' && auth.can('reports.financial')) {
    const data = await reports.financialReport();
    csv = reports.toCsv(['Class', 'Billed', 'Paid', 'Balance'], data.byClass.map((x) => [x.className, x.billed, x.paid, x.balance]));
  } else if (query.type === 'administrative' && auth.can('reports.administrative')) {
    const data = await reports.administrativeReport();
    csv = reports.toCsv(['Class', 'Total', 'Male', 'Female'], data.studentsByClass.map((x) => [x.className, x.total, x.male, x.female]));
  } else {
    throw forbidden('You do not have permission to export this report');
  }
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${query.type}-report.csv"`);
  res.send(csv);
});
