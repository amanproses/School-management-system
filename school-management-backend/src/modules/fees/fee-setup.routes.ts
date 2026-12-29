import { z } from 'zod';
import { inTransaction } from '../../database/connection.ts';
import { AcademicSession, FeeCategory, FeeInstallment, FeeInvoice, FeeStructure, FeeStructureItem, SchoolClass } from '../../database/models/index.ts';
import { audit } from '../../shared/audit.ts';
import { crudRoutes } from '../../shared/crud.ts';
import { conflict, found, notFound, unprocessable } from '../../shared/errors.ts';
import { gridRoutes } from '../../shared/grid/export.ts';
import { createRouter, idParams } from '../../shared/http/router.ts';
import { amountSchema, money, sum } from '../../shared/money.ts';
import { dateSchema } from '../../shared/person.ts';

export const feeSetupRoutes = createRouter('/fee-setup');
const r = feeSetupRoutes;
const staffView = ['fee.create', 'fee.collect'] as const;

crudRoutes(r, {
  path: '/categories', entity: 'fee_category', view: staffView, manage: 'fee.create',
  schema: z.object({ name: z.string().trim().min(1, 'Enter a name').max(100), description: z.string().trim().max(255).nullish(), isActive: z.boolean().default(true) }),
  grid: { name: 'fee-categories', title: 'Fee categories', model: FeeCategory, defaultSort: 'name:asc', fields: { name: { label: 'Name', type: 'text', searchable: true }, description: { label: 'Description', type: 'text', searchable: true }, isActive: { label: 'Active', type: 'boolean' } } },
});
const structureSchema = z.object({
  sessionId: z.uuid(), classId: z.uuid(), name: z.string().trim().min(1, 'Enter a name').max(100), isActive: z.boolean().default(true),
  items: z.array(z.object({ categoryId: z.uuid(), amount: amountSchema })).min(1, 'Add at least one fee').max(30),
  installments: z.array(z.object({ name: z.string().trim().min(1, 'Enter a name').max(60), dueOn: dateSchema(), amount: amountSchema })).min(1, 'Add at least one installment').max(24),
}).superRefine((v, ctx) => {
  if (new Set(v.items.map((i) => i.categoryId)).size !== v.items.length) ctx.addIssue({ code: 'custom', path: ['items'], message: 'Use each fee category once' });
  if (new Set(v.installments.map((i) => i.name.toLowerCase())).size !== v.installments.length) ctx.addIssue({ code: 'custom', path: ['installments'], message: 'Give each installment its own name' });
  const [fees, due] = [sum(v.items.map((i) => i.amount)), sum(v.installments.map((i) => i.amount))];
  if (!fees.eq(due)) ctx.addIssue({ code: 'custom', path: ['installments'], message: `Installments add up to ${money(due)}, but the fees add up to ${money(fees)}` });
});
type StructureInput = z.output<typeof structureSchema>;

async function save(input: StructureInput, id?: string) {
  return inTransaction(async () => {
    const session = found(await AcademicSession.findByPk(input.sessionId), 'Academic session');
    found(await SchoolClass.findByPk(input.classId), 'Class');
    const categoryIds = input.items.map((i) => i.categoryId);
    if ((await FeeCategory.count({ where: { id: categoryIds } })) !== categoryIds.length) throw notFound('Fee category');
    if (input.installments.some((i) => i.dueOn > session.endsOn)) throw unprocessable(`Every due date must fall before the session ends on ${session.endsOn}`);
    const { items, installments, ...fields } = input;
    const values = { ...fields, totalAmount: money(sum(items.map((i) => i.amount))) };
    const current = id ? found(await FeeStructure.findByPk(id, { lock: true }), 'Fee structure') : null;
    const twin = await FeeStructure.findOne({ where: { sessionId: input.sessionId, classId: input.classId, name: input.name } });
    if (twin && twin.id !== id) throw conflict('This class already has a fee structure with this name');
    // Invoices copy the amounts and installment names, so those are fixed once invoices exist.
    if (current && (await FeeInvoice.count({ where: { structureId: current.id } }))) {
      const [oldItems, oldInstallments] = await Promise.all([FeeStructureItem.findAll({ where: { structureId: current.id } }), FeeInstallment.findAll({ where: { structureId: current.id } })]);
      const same = (a: string[], b: string[]) => a.sort().join() === b.sort().join();
      if (current.sessionId !== input.sessionId || current.classId !== input.classId || !same(oldItems.map((i) => `${i.categoryId}:${i.amount}`), input.items.map((i) => `${i.categoryId}:${i.amount}`)) || !same(oldInstallments.map((i) => `${i.name}:${i.dueOn}:${i.amount}`), input.installments.map((i) => `${i.name}:${i.dueOn}:${i.amount}`)))
        throw unprocessable('Invoices were already created from this structure, so its amounts are fixed. Add another structure instead.');
    }
    const before = current?.get({ plain: true });
    const row = current ? await current.update(values) : await FeeStructure.create(values);
    if (current) {
      await FeeStructureItem.destroy({ where: { structureId: row.id } });
      await FeeInstallment.destroy({ where: { structureId: row.id } });
    }
    await FeeStructureItem.bulkCreate(items.map((i) => ({ ...i, structureId: row.id })));
    await FeeInstallment.bulkCreate(installments.map((i, sortOrder) => ({ ...i, sortOrder, structureId: row.id })));
    await audit({ action: `fee_structure.${current ? 'update' : 'create'}`, entityType: 'fee_structure', entityId: row.id, before, after: row.get({ plain: true }) });
    return { id: row.id, totalAmount: row.totalAmount };
  });
}
gridRoutes(r, '/structures', {
  name: 'fee-structures', title: 'Fee structures', model: FeeStructure, defaultSort: 'sessionStart:desc,classOrder:asc', include: [{ association: 'session' }, { association: 'class' }],
  fields: {
    name: { label: 'Name', type: 'text', searchable: true }, className: { label: 'Class', type: 'text', path: 'class.name', searchable: true }, sessionName: { label: 'Session', type: 'text', path: 'session.name', searchable: true },
    totalAmount: { label: 'Total', type: 'money' }, isActive: { label: 'Active', type: 'boolean' }, sessionStart: { label: 'Session start', type: 'date', path: 'session.startsOn' }, classOrder: { label: 'Class order', type: 'number', path: 'class.sortOrder' },
  },
}, { access: 'school', permission: staffView });
r.get('/structures/:id', { access: 'school', permission: staffView, params: idParams }, async ({ params }) =>
  found(await FeeStructure.findByPk(params.id, { include: [{ association: 'items' }, { association: 'installments' }], order: [[{ model: FeeInstallment, as: 'installments' }, 'sortOrder', 'ASC']] }), 'Fee structure'));
r.post('/structures', { access: 'school', permission: 'fee.create', body: structureSchema, status: 201 }, ({ body }) => save(body));
r.put('/structures/:id', { access: 'school', permission: 'fee.create', params: idParams, body: structureSchema }, ({ params, body }) => save(body, params.id));
r.delete('/structures/:id', { access: 'school', permission: 'fee.create', params: idParams }, ({ params }) =>
  inTransaction(async () => {
    const row = found(await FeeStructure.findByPk(params.id, { lock: true }), 'Fee structure');
    await row.destroy();
    await audit({ action: 'fee_structure.delete', entityType: 'fee_structure', entityId: row.id, before: row.get({ plain: true }) });
  }));
