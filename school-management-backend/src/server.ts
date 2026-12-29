import { createApp } from './app.ts';
import { env } from './config/env.ts';
import { logger } from './config/logger.ts';
import { sequelize } from './database/connection.ts';

await sequelize.authenticate();
const server = createApp().listen(env.PORT, () => logger.info(`API listening on port ${env.PORT}`));

// Longer than the proxy in front keeps idle connections. Otherwise it may send a request on one this server has just closed.
server.keepAliveTimeout = 75_000;
server.headersTimeout = 80_000;

let stopping = false;
function shutdown(signal: string) {
  if (stopping) return;
  stopping = true;
  logger.info({ signal }, 'Shutting down');
  const force = setTimeout(() => process.exit(1), 10_000);
  force.unref();
  server.close(() => {
    sequelize.close().then(() => process.exit(0), (err: unknown) => {
      logger.error({ err }, 'Could not close the database pool');
      process.exit(1);
    });
  });
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
