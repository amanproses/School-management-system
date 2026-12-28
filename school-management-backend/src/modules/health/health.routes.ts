import { sequelize } from '../../database/connection.ts';
import { AppError } from '../../shared/errors.ts';
import { createRouter } from '../../shared/http/router.ts';

export const healthRoutes = createRouter('/health');
healthRoutes.get('/live', { access: 'public' }, () => ({ status: 'ok' }));
healthRoutes.get('/ready', { access: 'public' }, async () => {
  try {
    await sequelize.authenticate();
  } catch (cause) {
    throw Object.assign(new AppError(503, 'DATABASE_UNAVAILABLE', 'The database is not reachable'), { cause });
  }
  return { status: 'ok', database: 'ok' };
});
