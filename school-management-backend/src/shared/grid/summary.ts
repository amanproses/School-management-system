import { Decimal } from 'decimal.js';
import { col, fn, literal, type Includeable, type IncludeOptions, type WhereOptions } from 'sequelize';
import type { AuthContext } from '../auth-context.ts';
import { badRequest } from '../errors.ts';
import { columnOf, gridWhere, visibleFields, type GridDefinition, type GridQuery } from './grid.ts';

export const MEASURES = ['sum', 'average', 'min', 'max'] as const;
export interface SummaryQuery extends Pick<GridQuery, 'filter' | 'search'> {
  /** The number of records is always returned. These add figures over a number or money field. */
  measures?: { field: string; measure: (typeof MEASURES)[number] }[];
  /** A field, or `field:month` for a date */
  groupBy?: string;
  limit?: number;
}
const sqlName = { sum: 'SUM', average: 'AVG', min: 'MIN', max: 'MAX' } as const;

/** Joined tables are needed for filters and groups only. Selecting their columns would break the grouping. */
const joinOnly = (include: Includeable[] = []): IncludeOptions[] =>
  include.map((i) => {
    const options = i as IncludeOptions;
    return { ...options, attributes: [], ...(options.include ? { include: joinOnly(options.include) } : {}) };
  });

/** Lets the database count and add up, so a figure is exact however many records there are. */
export async function summarize(def: GridDefinition, query: SummaryQuery, auth: AuthContext, scope?: WhereOptions) {
  const allowed = new Set(visibleFields(def, auth));
  const field = (key: string) => {
    if (!allowed.has(key)) throw badRequest(`Unknown field: ${key}`);
    return def.fields[key]!;
  };
  const measures = (query.measures ?? []).map(({ field: key, measure }) => {
    const { type, label } = field(key);
    if (type !== 'number' && type !== 'money') throw badRequest(`${label} is not a number, so it has no ${measure}`);
    return { alias: `${measure}_${key}`, sql: fn(sqlName[measure], columnOf(def, key)), type };
  });

  const [groupKey = '', part, ...rest] = (query.groupBy ?? '').split(':');
  const groupField = query.groupBy ? field(groupKey) : undefined;
  if (rest.length || (part !== undefined && part !== 'month')) throw badRequest('Group by a field, or by field:month for a date');
  // Timestamps are kept in UTC, so their month could differ from the month at the school.
  if (part && groupField?.type !== 'date') throw badRequest(`${groupField?.label ?? groupKey} cannot be grouped by month`);

  const count = fn('COUNT', col(`${def.model.name}.id`));
  const base = { where: gridWhere(def, query, auth, scope), include: joinOnly(def.include), subQuery: false, raw: true } as const;
  const figures = [[count, 'count'], ...measures.map((m) => [m.sql, m.alias])] as [typeof count, string][];
  const read = (row: Record<string, unknown>) => ({
    count: Number(row.count),
    ...Object.fromEntries(measures.map(({ alias, type }) => {
      const value = row[alias] as string | number | null;
      // No records: a sum is zero, but there is no average, smallest or largest.
      if (value === null) return [alias, alias.startsWith('sum_') ? (type === 'money' ? '0.00' : 0) : null];
      return [alias, type === 'money' ? new Decimal(value).toFixed(2) : new Decimal(value).toDecimalPlaces(2).toNumber()];
    })),
  });

  const total = read((await def.model.findAll({ ...base, attributes: figures }))[0] as unknown as Record<string, unknown>);
  if (!groupField) return { total };

  const column = columnOf(def, groupKey);
  const by = part ? fn('DATE_FORMAT', column, '%Y-%m') : column;
  const limit = query.limit ?? 50;
  const rows = (await def.model.findAll({
    ...base, attributes: [[by as typeof count, 'groupValue'], ...figures], group: [by as typeof count],
    // Dates read best in order. Other groups start with the largest.
    order: groupField.type === 'date' || groupField.type === 'datetime' ? [[by as typeof count, 'DESC']] : [[measures[0]?.sql ?? count, 'DESC'], [literal('`groupValue`'), 'ASC']],
    limit: limit + 1,
  })) as unknown as Record<string, unknown>[];
  const name = part ? `${groupKey}Month` : groupKey;
  const value = (v: unknown) => (groupField.type === 'boolean' && v !== null ? Boolean(v) : v);
  return { total, groups: rows.slice(0, limit).map((row) => ({ [name]: value(row.groupValue), ...read(row) })), moreGroups: rows.length > limit };
}
