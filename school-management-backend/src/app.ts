import cookieParser from 'cookie-parser';
import express from 'express';
import helmet from 'helmet';
import { randomUUID } from 'node:crypto';
import { pinoHttp } from 'pino-http';
import { env } from './config/env.ts';
import { logger } from './config/logger.ts';
import { errorHandler, notFoundHandler } from './middleware/error-handler.ts';
import { academicRoutes } from './modules/academics/academics.routes.ts';
import { announcementRoutes } from './modules/announcements/announcements.routes.ts';
import { assistantRoutes } from './modules/assistant/assistant.routes.ts';
import { attendanceRoutes } from './modules/attendance/attendance.routes.ts';
import { homeRoutes } from './modules/home/home.routes.ts';
import { homeworkRoutes } from './modules/homework/homework.routes.ts';
import { libraryRoutes } from './modules/library/library.routes.ts';
import { notificationRoutes } from './modules/notifications/notifications.routes.ts';
import { reportRoutes } from './modules/reports/reports.routes.ts';
import { timetableRoutes } from './modules/timetable/timetable.routes.ts';
import { transportRoutes } from './modules/transport/transport.routes.ts';
import { admissionRoutes } from './modules/admissions/admissions.routes.ts';
import { auditRoutes } from './modules/audit/audit.routes.ts';
import { authRoutes } from './modules/auth/auth.routes.ts';
import { fileRoutes } from './modules/files/files.routes.ts';
import { employeeRoutes } from './modules/employees/employees.routes.ts';
import { examRoutes } from './modules/exams/exams.routes.ts';
import { feeRoutes } from './modules/fees/fees.routes.ts';
import { feeSetupRoutes } from './modules/fees/fee-setup.routes.ts';
import { gridViewRoutes } from './modules/grid-views/grid-views.routes.ts';
import { healthRoutes } from './modules/health/health.routes.ts';
import { leaveRoutes } from './modules/leave/leave.routes.ts';
import { parentRoutes } from './modules/parents/parents.routes.ts';
import { platformRoutes } from './modules/platform/platform.routes.ts';
import { registrationRoutes } from './modules/registrations/registrations.routes.ts';
import { roleRoutes } from './modules/roles/roles.routes.ts';
import { schoolRoutes } from './modules/school/school.routes.ts';
import { studentRoutes } from './modules/students/students.routes.ts';
import { userRoutes } from './modules/users/users.routes.ts';
import type { ApiRouter } from './shared/http/router.ts';

const modules: ApiRouter[] = [healthRoutes, authRoutes, userRoutes, roleRoutes, auditRoutes, gridViewRoutes, fileRoutes, registrationRoutes, platformRoutes, schoolRoutes, academicRoutes, feeSetupRoutes, employeeRoutes, leaveRoutes, studentRoutes, parentRoutes, admissionRoutes, attendanceRoutes, timetableRoutes, homeworkRoutes, feeRoutes, examRoutes, libraryRoutes, transportRoutes, announcementRoutes, notificationRoutes, reportRoutes, homeRoutes, assistantRoutes];

export function createApp() {
  const app = express();
  app.set('trust proxy', env.TRUST_PROXY);
  app.disable('x-powered-by');
  app.use(helmet());
  app.use(pinoHttp({
    logger,
    genReqId: () => randomUUID(),
    // Query strings can hold names and one-time tokens, so only the path is logged.
    serializers: { req: (r: { id: string; method: string; url: string }) => ({ id: r.id, method: r.method, path: r.url.split('?')[0] }), res: (r: { statusCode: number }) => ({ status: r.statusCode }) },
    autoLogging: { ignore: (req) => req.url?.includes('/health/') ?? false },
  }));
  app.use(cookieParser());
  app.use(express.json({ limit: '1mb', verify: (req, _res, buf) => void ((req as { rawBody?: Buffer }).rawBody = buf) }));
  for (const m of modules) app.use(`/api/v1${m.prefix}`, m.router);
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
