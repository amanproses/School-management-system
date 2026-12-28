import { z } from 'zod';
import { inTransaction } from '../../database/connection.ts';
import { GridView } from '../../database/models/index.ts';
import { found, unprocessable } from '../../shared/errors.ts';
import { createRouter, idParams } from '../../shared/http/router.ts';

const module = z.string().regex(/^[a-z][a-z0-9-]{1,59}$/);
const key = z.string().max(60);
const state = z.strictObject({
  columnOrder: z.array(key).max(100).optional(),
  columnVisibility: z.record(key, z.boolean()).optional(),
  columnSizing: z.record(key, z.number().min(40).max(1000)).optional(),
  columnPinning: z.strictObject({ start: z.array(key).max(100).optional(), end: z.array(key).max(100).optional() }).optional(),
  density: z.enum(['compact', 'standard', 'comfortable']).optional(),
  pageSize: z.number().int().min(1).max(100).optional(),
  sort: z.string().max(300).optional(),
  filter: z.string().max(8000).optional(),
});
const viewSchema = z.object({ name: z.string().trim().min(1).max(100), isDefault: z.boolean().default(false), state });

export const gridViewRoutes = createRouter('/grid-views');
const r = gridViewRoutes;
const own = { access: 'signed-in', reason: 'Rows are always filtered by the signed-in user' } as const;

const clearDefault = (userId: string, mod: string) => GridView.update({ isDefault: false }, { where: { userId, module: mod, isDefault: true } });

r.get('/', { ...own, query: z.object({ module }) }, ({ auth, query }) =>
  GridView.findAll({ attributes: ['id', 'name', 'isDefault', 'state'], where: { userId: auth.userId, module: query.module }, order: [['name', 'ASC']] }));
r.post('/', { ...own, body: viewSchema.extend({ module }), status: 201 }, ({ auth, body }) =>
  inTransaction(async () => {
    if ((await GridView.count({ where: { userId: auth.userId, module: body.module } })) >= 20) throw unprocessable('You can save up to 20 views for each table');
    if (body.isDefault) await clearDefault(auth.userId, body.module);
    return GridView.create({ ...body, userId: auth.userId });
  }));
r.patch('/:id', { ...own, params: idParams, body: z.object({ name: viewSchema.shape.name, isDefault: z.boolean(), state }).partial() }, ({ auth, params, body }) =>
  inTransaction(async () => {
    const view = found(await GridView.findOne({ where: { id: params.id, userId: auth.userId } }), 'View');
    if (body.isDefault) await clearDefault(auth.userId, view.module);
    return view.update(body);
  }));
r.delete('/:id', { ...own, params: idParams }, async ({ auth, params }) => {
  found((await GridView.destroy({ where: { id: params.id, userId: auth.userId } })) || null, 'View');
});
