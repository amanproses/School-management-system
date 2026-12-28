import { QueryTypes } from 'sequelize';
import { inTransaction, sequelize, tenantQuery } from '../database/connection.ts';
import { requireSchoolId } from './context.ts';
import { uuid } from './uuid.ts';

/** Next value of a per-school counter. The row stays locked until the transaction ends, so numbers never repeat. */
export const nextValue = (name: string) =>
  inTransaction(async () => {
    await sequelize.query(
      'INSERT INTO sequences (id, school_id, name, value, created_at, updated_at) VALUES (:id, :schoolId, :name, 1, UTC_TIMESTAMP(), UTC_TIMESTAMP()) ON DUPLICATE KEY UPDATE value = value + 1, updated_at = UTC_TIMESTAMP()',
      { type: QueryTypes.INSERT, replacements: { id: uuid(), schoolId: requireSchoolId('numbers'), name } },
    );
    const [row] = await tenantQuery<{ value: number }>('SELECT value FROM sequences WHERE school_id = :schoolId AND name = :name', { name });
    return row!.value;
  });

/** Skips numbers that were typed in by hand earlier. */
export async function nextNumber(name: string, prefix: string, taken: (candidate: string) => Promise<boolean>) {
  for (;;) {
    const candidate = `${prefix}${String(await nextValue(name)).padStart(5, '0')}`;
    if (!(await taken(candidate))) return candidate;
  }
}

/** Reserves many numbers in one step, for bulk work. */
export const nextNumbers = (name: string, prefix: string, count: number) =>
  inTransaction(async () => {
    await sequelize.query(
      'INSERT INTO sequences (id, school_id, name, value, created_at, updated_at) VALUES (:id, :schoolId, :name, :count, UTC_TIMESTAMP(), UTC_TIMESTAMP()) ON DUPLICATE KEY UPDATE value = value + :count, updated_at = UTC_TIMESTAMP()',
      { type: QueryTypes.INSERT, replacements: { id: uuid(), schoolId: requireSchoolId('numbers'), name, count } },
    );
    const [row] = await tenantQuery<{ value: number }>('SELECT value FROM sequences WHERE school_id = :schoolId AND name = :name', { name });
    return Array.from({ length: count }, (_, i) => `${prefix}${String(row!.value - count + 1 + i).padStart(5, '0')}`);
  });
