import {
  DataTypes,
  Op,
  type Model,
  type ModelAttributeColumnOptions,
  type ModelStatic,
  type WhereOptions,
} from 'sequelize';
import { sequelize } from './connection.ts';
import { getContext, MissingTenantContextError } from '../shared/context.ts';
import { uuid } from '../shared/uuid.ts';

type Col<T> = ModelAttributeColumnOptions & { readonly __type: T };
const col = <T>(options: ModelAttributeColumnOptions) => ({ allowNull: false, ...options }) as Col<T>;
const UUID_TYPE = DataTypes.CHAR(36);

export const c = {
  ref: () => col<string>({ type: UUID_TYPE }),
  str: (length = 255) => col<string>({ type: DataTypes.STRING(length) }),
  text: () => col<string>({ type: DataTypes.TEXT }),
  int: () => col<number>({ type: DataTypes.INTEGER }),
  bool: (defaultValue = false) => col<boolean>({ type: DataTypes.BOOLEAN, defaultValue }),
  /** Decimals stay strings. Use shared/money for arithmetic. */
  dec: (precision = 12, scale = 2) => col<string>({ type: DataTypes.DECIMAL(precision, scale) }),
  date: () => col<string>({ type: DataTypes.DATEONLY }),
  time: () => col<string>({ type: DataTypes.TIME }),
  at: () => col<Date>({ type: DataTypes.DATE }),
  json: <T>() => col<T>({ type: DataTypes.JSON }),
  oneOf: <const V extends readonly string[]>(values: V, defaultValue?: V[number]) =>
    col<V[number]>({ type: DataTypes.STRING(30), validate: { isIn: [[...values]] }, defaultValue }),
  opt: <T>(inner: Col<T>) => ({ ...inner, allowNull: true }) as unknown as Col<T | null>,
  def: <T>(inner: Col<T>, defaultValue: T) => ({ ...inner, defaultValue }) as Col<T>,
};

type Infer<D> = { [K in keyof D]: D[K] extends Col<infer T> ? T : never };
type Tenancy = 'required' | 'optional' | 'none';
type TenantAttrs<M extends Tenancy> = M extends 'required'
  ? { schoolId: string }
  : M extends 'optional'
    ? { schoolId: string | null }
    : unknown;
export type Row<A extends object> = Model<A, Partial<A>> & A;

interface DefineOptions<M extends Tenancy> {
  tenancy: M;
  paranoid?: boolean;
  /** false for append-only tables that have only created_at */
  updatedAt?: boolean;
}

export const tenantModels = new Map<string, { model: ModelStatic<Model>; tenancy: Tenancy }>();

export function defineModel<D extends Record<string, ModelAttributeColumnOptions>, M extends Tenancy>(
  name: string,
  tableName: string,
  columns: D,
  options: DefineOptions<M>,
) {
  type Attrs = Infer<D> & TenantAttrs<M> & { id: string; createdAt: Date; updatedAt: Date };
  const { tenancy, paranoid = false, updatedAt = true } = options;
  const attributes: Record<string, ModelAttributeColumnOptions> = {
    id: { type: UUID_TYPE, primaryKey: true, defaultValue: uuid },
    ...(tenancy === 'none' ? {} : { schoolId: { type: UUID_TYPE, allowNull: tenancy === 'optional' } }),
    ...columns,
  };
  const model = sequelize.define(name, attributes, { tableName, paranoid, updatedAt: updatedAt ? 'updatedAt' : false });
  detachSnapshots(model);
  if (tenancy !== 'none') {
    guard(model, name);
    tenantModels.set(name, { model, tenancy });
  }
  return model as unknown as ModelStatic<Row<Attrs>>;
}

/**
 * Sequelize's get() can return the live values of the record. A "before" snapshot would then change together with the record,
 * and the audit log would see no difference. Returning a copy keeps snapshots fixed.
 */
function detachSnapshots(model: ModelStatic<Model>) {
  const prototype = model.prototype as unknown as { get: (this: Model & { dataValues: object }, ...args: unknown[]) => unknown };
  const original = prototype.get;
  prototype.get = function (...args) {
    const value = original.apply(this, args);
    return value === this.dataValues ? { ...this.dataValues } : value;
  };
}

/** Returns the school to filter by, or null for platform access. Throws when no context was established. */
function activeSchool(name: string): string | null {
  const ctx = getContext();
  if (ctx?.platform) return null;
  if (!ctx?.schoolId) throw new MissingTenantContextError(name);
  return ctx.schoolId;
}

function guard(model: ModelStatic<Model>, name: string) {
  const restrictBy = (key: string) => (options: { where?: WhereOptions }) => {
    const schoolId = activeSchool(name);
    if (!schoolId) return;
    const own = { [key]: schoolId };
    options.where = options.where ? { [Op.and]: [own, options.where] } : own;
  };
  const restrict = restrictBy('schoolId');
  // Sequelize has already translated attributes to column names when it runs the destroy and restore hooks.
  const restrictColumns = restrictBy('school_id');
  const own = (instance: Model) => {
    const schoolId = activeSchool(name);
    if (!schoolId) return;
    const current = instance.getDataValue('schoolId' as never) as string | null | undefined;
    if (instance.isNewRecord && current === undefined) instance.set('schoolId' as never, schoolId as never);
    else if (current !== schoolId) throw new Error(`${name} belongs to another school`);
  };

  model.addHook('beforeFind', restrict);
  model.addHook('beforeBulkUpdate', (options: { where?: WhereOptions; attributes?: Record<string, unknown> }) => {
    restrict(options);
    if (activeSchool(name) && options.attributes && 'schoolId' in options.attributes)
      throw new Error(`${name}.schoolId cannot be changed`);
  });
  model.addHook('beforeBulkDestroy', (options: { where?: WhereOptions; truncate?: boolean }) => {
    if (options.truncate) throw new Error(`${name} cannot be truncated`);
    restrictColumns(options);
  });
  model.addHook('beforeBulkRestore', restrictColumns);
  model.addHook('beforeValidate', own);
  model.addHook('beforeSave', own);
  model.addHook('beforeDestroy', own);
  model.addHook('beforeRestore', own);
  model.addHook('beforeBulkCreate', (instances: Model[]) => instances.forEach(own));
  model.addHook('beforeUpsert', () => {
    // MySQL upsert matches on any unique key, which could reach another school's row.
    throw new Error(`${name}: upsert is not supported on tenant models`);
  });

  // Sequelize 6 runs no hooks for aggregates and increments, so those entry points are wrapped.
  const target = model as unknown as Record<'aggregate' | 'increment', (...args: unknown[]) => Promise<unknown>>;
  const aggregate = target.aggregate;
  target.aggregate = function (attribute, fn, options) {
    const next = { ...((options as object) ?? {}) };
    restrict(next);
    return aggregate.call(this, attribute, fn, next);
  };
  const increment = target.increment;
  target.increment = function (fields, options) {
    const next = { ...((options as object) ?? {}) };
    restrict(next);
    return increment.call(this, fields, next);
  };
}
