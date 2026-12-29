import { col, Op, where as whereFn, type Includeable, type Model, type ModelStatic, type WhereOptions } from 'sequelize';
import { z } from 'zod';
import type { AuthContext } from '../auth-context.ts';
import { badRequest } from '../errors.ts';
import { Paged } from '../http/router.ts';
import type { Permission } from '../rbac/catalogue.ts';

export type FieldType = 'text' | 'number' | 'money' | 'date' | 'datetime' | 'enum' | 'boolean';
export interface GridField {
  label: string;
  type: FieldType;
  /** Attribute path. Joined to-one associations use dots, for example `class.name`. Defaults to the field key. */
  path?: string;
  searchable?: boolean;
  permission?: Permission;
}
export interface GridDefinition {
  name: string;
  title: string;
  model: ModelStatic<Model>;
  fields: Record<string, GridField>;
  /** To-one associations only. To-many joins would break pagination. */
  include?: Includeable[];
  defaultSort: string;
  /** Extra values for the row that are not columns, such as ids for links. */
  extra?: (row: Record<string, unknown>) => Record<string, unknown>;
  /** Adds to-many data for the page of rows in one extra query. */
  enrich?: (rows: Record<string, unknown>[]) => Promise<void>;
}

const operators = {
  text: ['contains', 'equals', 'not_equals', 'starts_with', 'is_empty', 'is_not_empty'],
  number: ['equals', 'not_equals', 'gt', 'gte', 'lt', 'lte', 'between', 'is_empty', 'is_not_empty'],
  enum: ['in', 'not_in'],
  boolean: ['equals'],
} as const;
const operatorsFor = (type: FieldType): readonly string[] =>
  type === 'text' || type === 'enum' || type === 'boolean' ? operators[type] : operators.number;

const scalar = z.union([z.string().max(200), z.number(), z.boolean()]);
const condition = z.strictObject({ field: z.string().max(60), operator: z.string().max(20), value: z.union([scalar, z.array(scalar).max(100)]).optional() });
type Condition = z.infer<typeof condition>;
interface Group { op: 'and' | 'or'; conditions: (Condition | Group)[] }
const group: z.ZodType<Group> = z.lazy(() =>
  z.strictObject({ op: z.enum(['and', 'or']), conditions: z.array(z.union([condition, group])).max(20) }),
);

export const gridQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  search: z.string().trim().max(100).optional(),
  sort: z.string().max(300).optional(),
  filter: z.string().max(8000).optional().transform((raw, ctx) => {
    if (!raw) return undefined;
    try {
      const parsed = group.safeParse(JSON.parse(raw));
      if (parsed.success) return parsed.data;
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
    }
    ctx.addIssue({ code: 'custom', message: 'Filter is not valid' });
    return z.NEVER;
  }),
});
export type GridQuery = z.output<typeof gridQuerySchema>;

const snake = (s: string) => s.replace(/[A-Z]/g, (m) => `_${m.toLowerCase()}`);
/** Builds a column reference from the server-side definition only. Client input never reaches this. */
export function columnOf(def: GridDefinition, key: string) {
  const parts = (def.fields[key]!.path ?? key).split('.');
  const attribute = snake(parts.pop()!);
  return col(`${parts.length ? parts.join('->') : def.model.name}.${attribute}`);
}
export const visibleFields = (def: GridDefinition, auth: AuthContext) =>
  Object.keys(def.fields).filter((k) => !def.fields[k]!.permission || auth.can(def.fields[k]!.permission));

const escapeLike = (v: string) => v.replace(/[\\%_]/g, (m) => `\\${m}`);
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function coerce(field: GridField, value: unknown): string | number | boolean {
  if (field.type === 'number' || field.type === 'money') {
    const n = Number(value);
    if (value === '' || !Number.isFinite(n)) throw badRequest(`${field.label} needs a number`);
    return n;
  }
  if (field.type === 'date' || field.type === 'datetime') {
    if (typeof value !== 'string' || !ISO_DATE.test(value) || Number.isNaN(Date.parse(value))) throw badRequest(`${field.label} needs a date`);
    return value;
  }
  if (field.type === 'boolean') {
    if (typeof value !== 'boolean') throw badRequest(`${field.label} needs true or false`);
    return value;
  }
  if (typeof value !== 'string' && typeof value !== 'number') throw badRequest(`${field.label} needs a value`);
  return String(value);
}

function toWhere(def: GridDefinition, allowed: Set<string>, node: Condition | Group, depth = 0): WhereOptions {
  if (depth > 3) throw badRequest('Filter is nested too deeply');
  if ('conditions' in node) {
    const parts = node.conditions.map((n) => toWhere(def, allowed, n, depth + 1));
    return parts.length ? { [node.op === 'and' ? Op.and : Op.or]: parts } : {};
  }
  if (!allowed.has(node.field)) throw badRequest(`Unknown filter field: ${node.field}`);
  const field = def.fields[node.field]!;
  if (!operatorsFor(field.type).includes(node.operator)) throw badRequest(`${field.label} does not support ${node.operator}`);
  const column = columnOf(def, node.field);
  const is = (logic: object) => whereFn(column, logic as never) as unknown as WhereOptions;
  const one = () => coerce(field, node.value);
  const many = (min: number, max: number) => {
    if (!Array.isArray(node.value) || node.value.length < min || node.value.length > max) throw badRequest(`${field.label} needs a list of values`);
    return node.value.map((v) => coerce(field, v));
  };
  // A date compared with a timestamp column covers the whole day.
  const dayEnd = (v: unknown) => (field.type === 'datetime' ? `${String(v)} 23:59:59` : v);
  switch (node.operator) {
    case 'contains': return is({ [Op.like]: `%${escapeLike(String(one()))}%` });
    case 'starts_with': return is({ [Op.like]: `${escapeLike(String(one()))}%` });
    case 'equals': return field.type === 'datetime' ? is({ [Op.between]: [one(), dayEnd(one())] }) : is({ [Op.eq]: one() });
    case 'not_equals': return field.type === 'datetime' ? is({ [Op.notBetween]: [one(), dayEnd(one())] }) : is({ [Op.ne]: one() });
    case 'gt': return is({ [Op.gt]: dayEnd(one()) });
    case 'gte': return is({ [Op.gte]: one() });
    case 'lt': return is({ [Op.lt]: one() });
    case 'lte': return is({ [Op.lte]: dayEnd(one()) });
    case 'between': { const [a, b] = many(2, 2); return is({ [Op.between]: [a, dayEnd(b)] }); }
    case 'in': return is({ [Op.in]: many(1, 100) });
    case 'not_in': return is({ [Op.notIn]: many(1, 100) });
    case 'is_empty': return field.type === 'text' ? ({ [Op.or]: [is({ [Op.is]: null }), is({ [Op.eq]: '' })] } as WhereOptions) : is({ [Op.is]: null });
    case 'is_not_empty': return field.type === 'text' ? ({ [Op.and]: [is({ [Op.not]: null }), is({ [Op.ne]: '' })] } as WhereOptions) : is({ [Op.not]: null });
    default: throw badRequest('Unknown filter operator');
  }
}

function toOrder(def: GridDefinition, allowed: Set<string>, sort: string) {
  const order = sort.split(',').slice(0, 5).map((part) => {
    const [key = '', direction = 'asc'] = part.split(':');
    if (!allowed.has(key)) throw badRequest(`Unknown sort field: ${key}`);
    if (direction !== 'asc' && direction !== 'desc') throw badRequest('Sort direction must be asc or desc');
    return [columnOf(def, key), direction.toUpperCase()] as [ReturnType<typeof col>, string];
  });
  // Stable paging needs a unique last key.
  return [...order, [col(`${def.model.name}.id`), 'ASC'] as [ReturnType<typeof col>, string]];
}

export const pick = (row: Record<string, unknown>, path: string) =>
  path.split('.').reduce<unknown>((v, k) => (v as Record<string, unknown> | null | undefined)?.[k], row) ?? null;

/** The rows a query means. Lists, exports and totals all use this, so they always count the same records. */
export function gridWhere(def: GridDefinition, query: Pick<GridQuery, 'filter' | 'search'>, auth: AuthContext, scope?: WhereOptions): WhereOptions {
  const keys = visibleFields(def, auth);
  const allowed = new Set(keys);
  const conditions: WhereOptions[] = [];
  if (scope) conditions.push(scope);
  if (query.filter) conditions.push(toWhere(def, allowed, query.filter));
  if (query.search) {
    const pattern = { [Op.like]: `%${escapeLike(query.search)}%` };
    const targets = keys.filter((k) => def.fields[k]!.searchable);
    conditions.push({ [Op.or]: targets.map((k) => whereFn(columnOf(def, k), pattern as never)) } as WhereOptions);
  }
  return { [Op.and]: conditions } as WhereOptions;
}

export async function runGrid(def: GridDefinition, query: GridQuery, auth: AuthContext, scope?: WhereOptions) {
  const keys = visibleFields(def, auth);
  const allowed = new Set(keys);
  const where = gridWhere(def, query, auth, scope);
  const [total, records] = await Promise.all([
    def.model.count({ where, include: def.include }),
    def.model.findAll({
      where, include: def.include, subQuery: false,
      order: toOrder(def, allowed, query.sort || def.defaultSort),
      limit: query.pageSize, offset: (query.page - 1) * query.pageSize,
    }),
  ]);
  const rows = records.map((record) => {
    const plain = record.get({ plain: true }) as Record<string, unknown>;
    return { id: plain.id as string, ...Object.fromEntries(keys.map((k) => [k, pick(plain, def.fields[k]!.path ?? k)])), ...def.extra?.(plain) } as Record<string, unknown>;
  });
  if (rows.length) await def.enrich?.(rows);
  return new Paged(rows, { page: query.page, pageSize: query.pageSize, total });
}
