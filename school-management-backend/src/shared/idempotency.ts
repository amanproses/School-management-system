import { createHash } from 'node:crypto';
import type { Request } from 'express';
import { UniqueConstraintError } from 'sequelize';
import { inTransaction } from '../database/connection.ts';
import { IdempotencyKey } from '../database/models/index.ts';
import { badRequest, conflict, found } from './errors.ts';

/**
 * Runs money-moving work once for each key. The key is stored in the same transaction as the work, so a repeat waits for
 * the first request and then gets its answer. If the first one failed, nothing is stored and the repeat may try again.
 */
export function idempotent<T extends object>(req: Request, scope: string, fn: () => Promise<T>): Promise<T> {
  const key = req.get('idempotency-key') ?? '';
  if (!/^[\w-]{16,100}$/.test(key)) throw badRequest('An Idempotency-Key header is required');
  const requestHash = createHash('sha256').update(JSON.stringify([req.path, req.body])).digest('hex');
  return inTransaction(async () => {
    try {
      const row = await IdempotencyKey.create({ scope, key, requestHash });
      const response = await fn();
      await row.update({ response });
      return response;
    } catch (error) {
      if (!(error instanceof UniqueConstraintError) || !Object.keys(error.fields).some((f) => f.includes('uq_idempotency'))) throw error;
      const earlier = found(await IdempotencyKey.findOne({ where: { scope, key } }));
      if (earlier.requestHash !== requestHash) throw conflict('This request key was already used for something else');
      return earlier.response as T;
    }
  });
}
