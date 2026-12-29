import { AsyncLocalStorage, AsyncResource } from 'node:async_hooks';
import { Sequelize, QueryTypes, Transaction } from 'sequelize';
import { env } from '../config/env.ts';
import { logger } from '../config/logger.ts';
import { requireSchoolId } from '../shared/context.ts';

// Transactions follow the async call chain, so a query inside inTransaction() can never run outside it by accident.
const store = new AsyncLocalStorage<Map<string, unknown>>();
const namespace = {
  run: (fn: (ctx: unknown) => unknown) => {
    const map = new Map<string, unknown>();
    return store.run(map, () => fn(map));
  },
  bind: <F extends (...args: never[]) => unknown>(fn: F) => AsyncResource.bind(fn as never),
  get: (key: string) => store.getStore()?.get(key),
  set: (key: string, value: unknown) => store.getStore()?.set(key, value),
};
Sequelize.useCLS(namespace);

export const sequelize = new Sequelize(env.DB_NAME, env.DB_USER, env.DB_PASSWORD, {
  host: env.DB_HOST,
  port: env.DB_PORT,
  dialect: 'mysql',
  // MySQL 8 asks for its public key on the first sign-in after a restart. That is only safe to accept when nobody can sit in between.
  dialectOptions: {
    allowPublicKeyRetrieval: ['127.0.0.1', '::1', 'localhost'].includes(env.DB_HOST),
    // "encrypt" accepts a self-signed certificate, so use it only inside a private network. Over the internet, use "verify".
    ...(env.DB_SSL !== 'off' && { ssl: { rejectUnauthorized: env.DB_SSL === 'verify' } }),
  },
  timezone: '+00:00',
  logging: env.LOG_LEVEL === 'debug' ? (sql) => logger.debug(sql) : false,
  pool: { max: env.DB_POOL_MAX, min: 0, acquire: 20_000, idle: 10_000 },
  // After waiting for a row lock, later reads must see what the other transaction committed.
  // REPEATABLE READ would keep showing the older snapshot.
  isolationLevel: Transaction.ISOLATION_LEVELS.READ_COMMITTED,
  define: { underscored: true },
});

export const currentTransaction = () => namespace.get('transaction') as Transaction | undefined | null;

/** Joins the surrounding transaction when there is one. */
export async function inTransaction<T>(fn: (t: Transaction) => Promise<T>): Promise<T> {
  const active = currentTransaction();
  return active ? fn(active) : sequelize.transaction(fn);
}

/** Raw SELECT for reports. The statement must filter on :schoolId, which is filled from the tenant context. */
export function tenantQuery<T extends object>(sql: string, replacements: Record<string, unknown> = {}): Promise<T[]> {
  if (!sql.includes(':schoolId')) throw new Error('tenantQuery requires :schoolId in the statement');
  return sequelize.query<T>(sql, {
    type: QueryTypes.SELECT,
    replacements: { ...replacements, schoolId: requireSchoolId('tenantQuery') },
  });
}
