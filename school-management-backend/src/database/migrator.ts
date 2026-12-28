import { SequelizeStorage, Umzug } from 'umzug';
import type { QueryInterface } from 'sequelize';
import { sequelize } from './connection.ts';
import { migrations } from './migrations/index.ts';
import { logger } from '../config/logger.ts';

export const migrator = new Umzug({
  migrations: migrations.map((m) => ({
    name: m.name,
    up: ({ context }: { context: QueryInterface }) => m.up(context),
    down: ({ context }: { context: QueryInterface }) => m.down(context),
  })),
  context: sequelize.getQueryInterface(),
  storage: new SequelizeStorage({ sequelize, tableName: 'schema_migrations' }),
  logger: { info: (m) => logger.info(m), warn: (m) => logger.warn(m), error: (m) => logger.error(m), debug: (m) => logger.debug(m) },
});
