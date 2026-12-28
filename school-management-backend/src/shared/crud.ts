import type { Model, ModelStatic, WhereOptions } from 'sequelize';
import type { z } from 'zod';
import { inTransaction } from '../database/connection.ts';
import { audit } from './audit.ts';
import { found } from './errors.ts';
import { gridRoutes } from './grid/export.ts';
import { pick, visibleFields, type GridDefinition } from './grid/grid.ts';
import { idParams, type ApiRouter } from './http/router.ts';
import type { Permission } from './rbac/catalogue.ts';

interface CrudOptions<S extends z.ZodObject> {
  path: string;
  /** Singular, used in messages and the audit log */
  entity: string;
  grid: GridDefinition;
  schema: S;
  view: Permission | readonly Permission[];
  manage: Permission;
  /** Rules that need the database. `current` is null on create. Runs inside the transaction. */
  check?: (values: Partial<z.output<S>>, current: Record<string, unknown> | null) => Promise<void>;
}
/** List, export, create, update and delete for simple school-owned records. Deleting a record in use is refused by its foreign keys. */
export function crudRoutes<S extends z.ZodObject>(r: ApiRouter, { path, entity, grid, schema, view, manage, check }: CrudOptions<S>) {
  const model = grid.model as ModelStatic<Model>;
  const label = entity.replaceAll('_', ' ').replace(/^./, (m) => m.toUpperCase());
  const get = async (id: string, lock = false) => found(await model.findOne({ where: { id } as WhereOptions, ...(lock ? { lock: true } : {}) }), label);
  const plain = (row: Model) => row.get({ plain: true }) as Record<string, unknown>;
  const edit = { access: 'school', permission: manage } as const;

  gridRoutes(r, path, grid, { access: 'school', permission: view });
  r.get(`${path}/:id`, { access: 'school', permission: view, params: idParams }, async ({ auth, params }) => {
    const row = found(await model.findOne({ where: { id: params.id } as WhereOptions, include: grid.include }), label);
    const data = plain(row);
    const allowed = new Set(visibleFields(grid, auth));
    const joined = Object.entries(grid.fields).filter(([k, f]) => allowed.has(k) && f.path?.includes('.')).map(([k, f]) => [k, pick(data, f.path!)]);
    return { ...data, ...Object.fromEntries(joined) };
  });
  r.post(path, { ...edit, body: schema, status: 201 }, ({ body }) =>
    inTransaction(async () => {
      const values = body as z.output<S>;
      await check?.(values, null);
      const row = await model.create(values as never);
      await audit({ action: `${entity}.create`, entityType: entity, entityId: plain(row).id as string, after: plain(row) });
      return row;
    }));
  r.patch(`${path}/:id`, { ...edit, params: idParams, body: schema.partial() }, ({ params, body, req }) =>
    inTransaction(async () => {
      const row = await get(params.id, true);
      const before = plain(row);
      // Schema defaults are for new records. On update only fields that were sent may change.
      const sent = req.body as object;
      const values = Object.fromEntries(Object.entries(body as object).filter(([k]) => k in sent)) as Partial<z.output<S>>;
      await check?.(values, before);
      await row.update(values as never);
      await audit({ action: `${entity}.update`, entityType: entity, entityId: params.id, before, after: plain(row) });
      return row;
    }));
  r.delete(`${path}/:id`, { ...edit, params: idParams }, ({ params }) =>
    inTransaction(async () => {
      const row = await get(params.id, true);
      await row.destroy();
      await audit({ action: `${entity}.delete`, entityType: entity, entityId: params.id, before: plain(row) });
    }));
}
