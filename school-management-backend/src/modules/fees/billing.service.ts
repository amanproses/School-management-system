import { Op } from 'sequelize';
import { z } from 'zod';
import { inTransaction } from '../../database/connection.ts';
import { FeeCategory, FeeDiscount, FeeInstallment, FeeInvoice, FeeInvoiceItem, FeeStructure, FeeStructureItem, Student, StudentEnrollment } from '../../database/models/index.ts';
import { audit } from '../../shared/audit.ts';
import { found, notFound, unprocessable } from '../../shared/errors.ts';
import { amountSchema, Decimal, money, sum } from '../../shared/money.ts';
import { nextNumbers } from '../../shared/numbers.ts';
import { today } from '../../shared/person.ts';

type Invoice = InstanceType<typeof FeeInvoice>;
type Installment = Pick<InstanceType<typeof FeeInstallment>, 'name' | 'dueOn' | 'amount'>;
type Discount = Pick<InstanceType<typeof FeeDiscount>, 'kind' | 'value' | 'name'>;

/** Balance and status always follow from the amounts and the due date. Nothing sets them by hand. */
export function figures(v: { subtotal: Decimal.Value; discount: Decimal.Value; paid: Decimal.Value; waived: Decimal.Value; dueOn: string }) {
  const total = new Decimal(v.subtotal).minus(v.discount);
  const balance = total.minus(v.paid).minus(v.waived);
  const status = balance.gt(0) ? (v.dueOn < today() ? 'overdue' : new Decimal(v.paid).gt(0) ? 'partially_paid' : 'pending') : new Decimal(v.waived).gt(0) ? 'waived' : 'paid';
  return { total: money(total), balance: money(balance), status: status as Invoice['status'] };
}
export function discountOn(subtotal: Decimal.Value, discounts: Discount[]) {
  const wanted = sum(discounts.map((d) => (d.kind === 'percent' ? new Decimal(subtotal).times(d.value).div(100) : d.value)));
  return money(Decimal.min(wanted.toDecimalPlaces(2), subtotal));
}
/** Splits an installment over the fee categories. The last line takes the rounding, so lines always add up. */
export function splitItems(items: { amount: string }[], installment: Decimal.Value) {
  const total = sum(items.map((i) => i.amount));
  let left = new Decimal(installment);
  return items.map((item, i) => {
    const part = i === items.length - 1 ? left : new Decimal(item.amount).times(installment).div(total).toDecimalPlaces(2);
    left = left.minus(part);
    return money(part);
  });
}
/** Moves unpaid invoices past their due date to overdue. Called before invoices are read. */
export const refreshOverdue = () => FeeInvoice.update({ status: 'overdue' }, { where: { status: ['pending', 'partially_paid'], dueOn: { [Op.lt]: today() } } });

async function issue(structure: InstanceType<typeof FeeStructure>, installments: Installment[], enrollments: { studentId: string; classId: string }[]) {
  const items = (await FeeStructureItem.findAll({ where: { structureId: structure.id }, include: [{ association: 'category', attributes: ['name'] }] })) as (InstanceType<typeof FeeStructureItem> & { category: { name: string } })[];
  const keyOf = (i: Installment) => `${structure.id}:${i.name}`.slice(0, 100);
  const studentIds = enrollments.map((e) => e.studentId);
  // Locking the students makes two people who press the button together take turns.
  await Student.findAll({ attributes: ['id'], where: { id: studentIds }, order: [['id', 'ASC']], lock: true });
  const existing = new Set((await FeeInvoice.findAll({ attributes: ['studentId', 'sourceKey'], where: { studentId: studentIds, sourceKey: installments.map(keyOf) } })).map((i) => `${i.studentId}|${i.sourceKey}`));
  const discounts = await FeeDiscount.findAll({ where: { studentId: studentIds, sessionId: structure.sessionId, isActive: true } });
  const wanted = enrollments.flatMap((e) => installments.filter((i) => !existing.has(`${e.studentId}|${keyOf(i)}`)).map((installment) => ({ e, installment })));
  if (!wanted.length) return 0;
  const numbers = await nextNumbers('invoice', 'INV', wanted.length);
  const rows = await FeeInvoice.bulkCreate(wanted.map(({ e, installment }, n) => {
    const own = discounts.filter((d) => d.studentId === e.studentId);
    const discount = discountOn(installment.amount, own);
    return {
      invoiceNumber: numbers[n]!, studentId: e.studentId, sessionId: structure.sessionId, classId: e.classId, structureId: structure.id, sourceKey: keyOf(installment), title: `${structure.name}, ${installment.name}`, issuedOn: today(), dueOn: installment.dueOn,
      subtotal: installment.amount, discount, discountReason: own.length ? own.map((d) => d.name).join(', ').slice(0, 500) : null, ...figures({ subtotal: installment.amount, discount, paid: 0, waived: 0, dueOn: installment.dueOn }),
    };
  }));
  await FeeInvoiceItem.bulkCreate(rows.flatMap((row, n) => splitItems(items, wanted[n]!.installment.amount).map((amount, i) => ({ invoiceId: row.id, categoryId: items[i]!.categoryId, description: items[i]!.category.name, amount })).filter((x) => Number(x.amount) > 0)));
  return rows.length;
}

export const generateSchema = z.object({ structureId: z.uuid('Choose a fee structure'), installments: z.array(z.string().max(60)).min(1).max(24).optional(), studentId: z.uuid().optional() });
/** Creates the missing invoices for a class, or for one student. Running it again creates nothing twice. */
export const generate = ({ structureId, installments: names, studentId }: z.output<typeof generateSchema>) =>
  inTransaction(async () => {
    const structure = found(await FeeStructure.findByPk(structureId), 'Fee structure');
    if (!structure.isActive) throw unprocessable('This fee structure is not active');
    const all = await FeeInstallment.findAll({ where: { structureId }, order: [['sortOrder', 'ASC']] });
    const chosen = names ? all.filter((i) => names.includes(i.name)) : all;
    if (!chosen.length) throw notFound('Installment');
    const enrollments = await StudentEnrollment.findAll({ where: { sessionId: structure.sessionId, classId: structure.classId, status: 'active', ...(studentId ? { studentId } : {}) } });
    if (!enrollments.length) throw unprocessable('There are no active students in this class for that session');
    const created = await issue(structure, chosen, enrollments);
    if (created) await audit({ action: 'invoice.generate', entityType: 'fee_structure', entityId: structureId, summary: `${structure.name}, ${created} invoices` });
    return { created, skipped: enrollments.length * chosen.length - created };
  });
/** New students owe the installments that are still to come. Earlier ones can be added by hand. */
export async function invoiceEnrolment(enrollment: { studentId: string; sessionId: string; classId: string }) {
  for (const structure of await FeeStructure.findAll({ where: { sessionId: enrollment.sessionId, classId: enrollment.classId, isActive: true } })) {
    const upcoming = await FeeInstallment.findAll({ where: { structureId: structure.id, dueOn: { [Op.gte]: today() } }, order: [['sortOrder', 'ASC']] });
    if (upcoming.length) await issue(structure, upcoming, [enrollment]);
  }
}

export const invoiceSchema = z.object({
  studentId: z.uuid('Choose a student'), title: z.string().trim().min(1, 'Enter a title').max(160), dueOn: z.iso.date('Choose a date'),
  items: z.array(z.object({ categoryId: z.uuid('Choose a category'), amount: amountSchema })).min(1, 'Add at least one fee').max(30),
});
export const createInvoice = (input: z.output<typeof invoiceSchema>) =>
  inTransaction(async () => {
    const student = found(await Student.findByPk(input.studentId), 'Student');
    const enrollment = found(student.currentEnrollmentId ? await StudentEnrollment.findByPk(student.currentEnrollmentId) : null, 'Enrollment');
    if (input.dueOn < today()) throw unprocessable('The due date has already passed');
    const categories = new Map((await FeeCategory.findAll({ where: { id: input.items.map((i) => i.categoryId) } })).map((c) => [c.id, c.name]));
    if (input.items.some((i) => !categories.has(i.categoryId))) throw notFound('Fee category');
    const subtotal = money(sum(input.items.map((i) => i.amount)));
    const [invoiceNumber] = await nextNumbers('invoice', 'INV', 1);
    const row = await FeeInvoice.create({ invoiceNumber: invoiceNumber!, studentId: student.id, sessionId: enrollment.sessionId, classId: enrollment.classId, title: input.title, issuedOn: today(), dueOn: input.dueOn, subtotal, discount: '0.00', ...figures({ subtotal, discount: 0, paid: 0, waived: 0, dueOn: input.dueOn }) });
    await FeeInvoiceItem.bulkCreate(input.items.map((i) => ({ ...i, invoiceId: row.id, description: categories.get(i.categoryId)! })));
    await audit({ action: 'invoice.create', entityType: 'invoice', entityId: row.id, summary: `${row.invoiceNumber}, ${student.fullName}`, after: row.get({ plain: true }) });
    return row;
  });

async function change(id: string, action: string, reason: string, values: (row: Invoice) => Partial<Invoice>) {
  return inTransaction(async () => {
    const row = found(await FeeInvoice.findByPk(id, { lock: true }), 'Invoice');
    if (row.status === 'cancelled') throw unprocessable('This invoice is cancelled');
    const before = row.get({ plain: true });
    await row.update(values(row));
    await audit({ action: `invoice.${action}`, entityType: 'invoice', entityId: id, summary: `${row.invoiceNumber}: ${reason}`, before, after: row.get({ plain: true }) });
    return row;
  });
}
const reason = z.string().trim().min(3, 'Give a reason').max(500);
export const reasonSchema = z.object({ reason });
export const discountSchema = z.object({ amount: z.union([z.literal('0'), z.literal('0.00'), amountSchema]), reason });
/** Replaces the discount on one invoice. It can never go below what was already paid. */
export const setDiscount = (id: string, input: z.output<typeof discountSchema>) =>
  change(id, 'discount', input.reason, (row) => {
    const next = { ...row.get({ plain: true }), discount: money(input.amount) };
    if (new Decimal(row.subtotal).minus(next.discount).lt(sum([row.paid, row.waived]))) throw unprocessable('The discount is larger than what is still owed');
    return { discount: next.discount, discountReason: input.reason, ...figures(next) };
  });
export const waive = (id: string, input: z.output<typeof reasonSchema>) =>
  change(id, 'waive', input.reason, (row) => {
    if (!Number(row.balance)) throw unprocessable('Nothing is owed on this invoice');
    const waived = money(sum([row.waived, row.balance]));
    return { waived, closedReason: input.reason, ...figures({ ...row.get({ plain: true }), waived }) };
  });
export const cancel = (id: string, input: z.output<typeof reasonSchema>) =>
  change(id, 'cancel', input.reason, (row) => {
    if (Number(row.paid)) throw unprocessable('Money was received for this invoice. Refund it first, or waive the rest.');
    return { status: 'cancelled', waived: row.total, balance: '0.00', sourceKey: null, closedReason: input.reason };
  });
