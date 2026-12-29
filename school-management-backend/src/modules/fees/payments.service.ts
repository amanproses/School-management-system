import { buffer } from 'node:stream/consumers';
import PDFDocument from 'pdfkit';
import type { Response } from 'express';
import { Op, type WhereOptions } from 'sequelize';
import { z } from 'zod';
import { logger } from '../../config/logger.ts';
import { inTransaction, tenantQuery } from '../../database/connection.ts';
import { FeeInvoice, Payment, PaymentAllocation, Refund, School, StoredFile, Student, StudentEnrollment, type RefundPart } from '../../database/models/index.ts';
import { audit } from '../../shared/audit.ts';
import type { AuthContext } from '../../shared/auth-context.ts';
import { requireSchoolId } from '../../shared/context.ts';
import { AppError, found, notFound, unprocessable } from '../../shared/errors.ts';
import { endPdf } from '../../shared/grid/export.ts';
import { amountSchema, Decimal, money, sum } from '../../shared/money.ts';
import { nextNumbers } from '../../shared/numbers.ts';
import { dateSchema, text, today } from '../../shared/person.ts';
import { gateway } from '../../shared/razorpay.ts';
import { storage } from '../../shared/storage.ts';
import { findStudent, ownedByStudentScope } from '../students/student-scope.ts';
import { figures, refreshOverdue } from './billing.service.ts';
import { drawReceipt } from './receipt.pdf.ts';

const OPEN = ['pending', 'partially_paid', 'overdue'] as const;
type Method = InstanceType<typeof Payment>['method'];
interface Receive { studentId: string; amount: string; method: Method; paidOn: string; reference?: string | null; note?: string | null; receivedBy: string | null; gatewayPaymentId?: string; invoiceIds?: string[] }

/**
 * Records money and spreads it over invoices, oldest due date first. Invoice rows are locked before the balance is read, so two payments
 * can never both count against the same balance. Must run inside a transaction.
 */
export async function receive({ invoiceIds, ...input }: Receive, allowExtra: boolean) {
  const invoices = await FeeInvoice.findAll({ where: { studentId: input.studentId, status: [...OPEN], ...(invoiceIds ? { id: invoiceIds } : {}) }, order: [['id', 'ASC']], lock: true });
  const owed = sum(invoices.map((i) => i.balance));
  let left = new Decimal(input.amount);
  if (left.gt(owed) && !allowExtra) throw unprocessable(owed.isZero() ? 'Nothing is owed on these invoices' : `Only ${money(owed)} is owed`);
  const [receiptNumber] = await nextNumbers('receipt', 'RCT', 1);
  const payment = await Payment.create({ ...input, receiptNumber: receiptNumber!, unallocated: money(Decimal.max(left.minus(owed), 0)) });
  for (const invoice of invoices.sort((a, b) => a.dueOn.localeCompare(b.dueOn) || a.invoiceNumber.localeCompare(b.invoiceNumber))) {
    const part = Decimal.min(left, invoice.balance);
    if (part.lte(0)) break;
    left = left.minus(part);
    await PaymentAllocation.create({ paymentId: payment.id, invoiceId: invoice.id, amount: money(part) });
    const paid = money(sum([invoice.paid, part]));
    await invoice.update({ paid, ...figures({ ...invoice.get({ plain: true }), paid }) });
  }
  await audit({ action: 'payment.receive', entityType: 'payment', entityId: payment.id, summary: `${payment.receiptNumber}, ${payment.amount}`, after: payment.get({ plain: true }) });
  return payment;
}
export const collectSchema = z.object({
  studentId: z.uuid('Choose a student'), amount: amountSchema, method: z.enum(['cash', 'cheque', 'bank_transfer']), paidOn: dateSchema().default(today).refine((d) => d <= today(), 'Must not be in the future'), reference: text(100), note: text(255),
  invoiceIds: z.array(z.uuid()).min(1).max(100).optional(),
}).refine((v) => v.method === 'cash' || v.reference, { path: ['reference'], message: 'Enter the cheque or transaction number' });
export async function collect(auth: AuthContext, input: z.output<typeof collectSchema>) {
  found(await Student.findByPk(input.studentId), 'Student');
  if (input.invoiceIds && (await FeeInvoice.count({ where: { id: input.invoiceIds, studentId: input.studentId } })) !== new Set(input.invoiceIds).size) throw notFound('Invoice');
  const payment = await receive({ ...input, receivedBy: auth.userId }, false);
  return { id: payment.id, receiptNumber: payment.receiptNumber, amount: payment.amount };
}

/** Takes refunded money back out of the invoices, or puts it back when a refund failed. */
async function moveRefund(payment: InstanceType<typeof Payment>, parts: RefundPart[], direction: 1 | -1) {
  const allocations = await PaymentAllocation.findAll({ where: { id: parts.map((p) => p.allocationId).filter((x): x is string => x !== null) } });
  const invoices = new Map((await FeeInvoice.findAll({ where: { id: allocations.map((a) => a.invoiceId) }, order: [['id', 'ASC']], lock: true })).map((i) => [i.id, i]));
  let unallocated = new Decimal(payment.unallocated);
  for (const part of parts) {
    const signed = new Decimal(part.amount).times(direction);
    if (!part.allocationId) { unallocated = unallocated.minus(signed); continue; }
    const allocation = allocations.find((a) => a.id === part.allocationId)!;
    const invoice = invoices.get(allocation.invoiceId)!;
    await allocation.update({ refunded: money(signed.plus(allocation.refunded)) });
    const paid = money(new Decimal(invoice.paid).minus(signed));
    await invoice.update({ paid, ...figures({ ...invoice.get({ plain: true }), paid }) });
  }
  const refunded = money(sum([payment.refunded, ...parts.map((p) => new Decimal(p.amount).times(direction))]));
  await payment.update({ refunded, unallocated: money(unallocated) });
}
export const refundSchema = z.object({ amount: amountSchema, reason: z.string().trim().min(3, 'Give a reason').max(500), reference: text(100) });
export async function startRefund(auth: AuthContext, id: string, input: z.output<typeof refundSchema>) {
  const payment = found(await Payment.findByPk(id, { lock: true }), 'Payment');
  const available = new Decimal(payment.amount).minus(payment.refunded);
  if (available.lt(input.amount)) throw unprocessable(`Only ${money(available)} of this payment can be refunded`);
  const allocations = await PaymentAllocation.findAll({ where: { paymentId: id }, order: [['createdAt', 'DESC'], ['id', 'ASC']] });
  let left = new Decimal(input.amount);
  const parts: RefundPart[] = [];
  // Money that was never used for an invoice goes back first.
  for (const [allocationId, most] of [[null, payment.unallocated], ...allocations.map((a) => [a.id, new Decimal(a.amount).minus(a.refunded)])] as [string | null, Decimal.Value][]) {
    const part = Decimal.min(left, most);
    if (part.gt(0)) parts.push({ allocationId, amount: money(part) });
    left = left.minus(part);
  }
  await moveRefund(payment, parts, 1);
  const refund = await Refund.create({ ...input, paymentId: id, refundedBy: auth.userId, parts, status: payment.method === 'razorpay' ? 'pending' : 'processed' });
  await audit({ action: 'payment.refund', entityType: 'payment', entityId: id, summary: `${payment.receiptNumber}, ${input.amount}: ${input.reason}`, after: { amount: input.amount, status: refund.status } });
  return { id: refund.id, status: refund.status as string, amount: refund.amount };
}
export const finishRefund = (refundId: string, status: 'processed' | 'failed', gatewayRefundId?: string) =>
  inTransaction(async () => {
    const { paymentId } = found(await Refund.findByPk(refundId), 'Refund');
    const payment = found(await Payment.findByPk(paymentId, { lock: true }));
    const refund = found(await Refund.findByPk(refundId, { lock: true }));
    if (refund.status !== 'pending') return refund.status;
    await refund.update({ status, gatewayRefundId: gatewayRefundId ?? refund.gatewayRefundId });
    if (status === 'failed') await moveRefund(payment, refund.parts, -1);
    await audit({ action: `payment.refund_${status}`, entityType: 'payment', entityId: paymentId, summary: `${payment.receiptNumber}, ${refund.amount}` });
    return refund.status;
  });
/** Sends a waiting refund to Razorpay. When Razorpay says no, the amounts go back. When it does not answer, the refund stays pending for the webhook. */
export async function sendRefund(refundId: string) {
  const refund = found(await Refund.findByPk(refundId, { include: [{ association: 'payment' }] }), 'Refund') as InstanceType<typeof Refund> & { payment: InstanceType<typeof Payment> };
  if (refund.status !== 'pending' || refund.gatewayRefundId || !refund.payment.gatewayPaymentId) return refund.status as string;
  let sent;
  try {
    sent = await gateway.refund(refund.payment.gatewayPaymentId, refund.amount, refund.id);
  } catch (error) {
    if (!(error instanceof AppError) && typeof (error as { statusCode?: unknown }).statusCode !== 'number') return 'pending';
    await finishRefund(refundId, 'failed');
    throw unprocessable('Razorpay refused this refund. Nothing was changed.');
  }
  await refund.update({ gatewayRefundId: sent.id });
  return sent.status === 'processed' ? finishRefund(refundId, 'processed', sent.id) : 'pending';
}

/** Asks Razorpay what became of a refund that got no answer. */
export async function checkRefund(refundId: string) {
  const refund = found(await Refund.findByPk(refundId, { include: [{ association: 'payment' }] }), 'Refund') as InstanceType<typeof Refund> & { payment: InstanceType<typeof Payment> };
  if (refund.status !== 'pending') return refund.status as string;
  const known = await gateway.findRefund(refund.payment.gatewayPaymentId!, refund.id);
  if (known) return known.status === 'pending' ? 'pending' : finishRefund(refundId, known.status === 'failed' ? 'failed' : 'processed', known.id);
  if (Date.now() - refund.createdAt.getTime() < 10 * 60_000) return 'pending';
  return finishRefund(refundId, 'failed');
}

export async function findInvoice(auth: AuthContext, id: string) {
  await refreshOverdue();
  const scope = await ownedByStudentScope(auth);
  return found(await FeeInvoice.findOne({
    where: { [Op.and]: [{ id }, ...(scope ? [scope] : [])] } as WhereOptions,
    include: [{ association: 'items' }, { association: 'student', attributes: ['id', 'fullName', 'admissionNumber'], paranoid: false }, { association: 'class', attributes: ['name'] }, { association: 'session', attributes: ['name'] }, { association: 'allocations', include: [{ association: 'payment', attributes: ['id', 'receiptNumber', 'paidOn', 'method'] }] }],
  }), 'Invoice');
}
export async function findPayment(auth: AuthContext, id: string) {
  const scope = await ownedByStudentScope(auth);
  return found(await Payment.findOne({
    where: { [Op.and]: [{ id }, ...(scope ? [scope] : [])] } as WhereOptions,
    include: [{ association: 'student', attributes: ['id', 'fullName', 'admissionNumber'], paranoid: false }, { association: 'receiver', attributes: ['name'] }, { association: 'refunds', attributes: ['id', 'amount', 'reason', 'reference', 'status', 'createdAt'] }, { association: 'allocations', include: [{ association: 'invoice', attributes: ['id', 'invoiceNumber', 'title'] }] }],
  }), 'Payment');
}
/** Everything a counter clerk or a parent needs about one student's fees. */
export async function account(auth: AuthContext, studentId: string) {
  await refreshOverdue();
  const student = await findStudent(auth, studentId);
  const [invoices, payments] = await Promise.all([
    FeeInvoice.findAll({ where: { studentId, status: { [Op.ne]: 'cancelled' } }, order: [['dueOn', 'ASC'], ['invoiceNumber', 'ASC']] }),
    Payment.findAll({ where: { studentId }, order: [['paidOn', 'DESC'], ['createdAt', 'DESC']] }),
  ]);
  const add = (pick: (i: InstanceType<typeof FeeInvoice>) => string, rows = invoices) => money(sum(rows.map(pick)));
  return {
    student: { id: student.id, fullName: student.fullName, admissionNumber: student.admissionNumber }, online: gateway.enabled,
    totals: { billed: add((i) => i.total), paid: add((i) => i.paid), balance: add((i) => i.balance), overdue: add((i) => i.balance, invoices.filter((i) => i.status === 'overdue')) }, invoices, payments,
  };
}
export async function summary() {
  await refreshOverdue();
  const month = `${today().slice(0, 7)}-01`;
  const [[owed], [got], byClass, byMethod] = await Promise.all([
    tenantQuery<{ outstanding: string; overdue: string; overdueStudents: number }>("SELECT COALESCE(SUM(balance), 0) AS outstanding, COALESCE(SUM(IF(status = 'overdue', balance, 0)), 0) AS overdue, COUNT(DISTINCT IF(status = 'overdue', student_id, NULL)) AS overdueStudents FROM student_fee_invoices WHERE school_id = :schoolId"),
    tenantQuery<{ today: string; month: string }>('SELECT COALESCE(SUM(IF(paid_on = :today, amount - refunded, 0)), 0) AS today, COALESCE(SUM(amount - refunded), 0) AS month FROM payments WHERE school_id = :schoolId AND paid_on >= :month', { today: today(), month }),
    tenantQuery<{ className: string; billed: string; paid: string; balance: string }>("SELECT c.name AS className, SUM(i.total - i.waived) AS billed, SUM(i.paid) AS paid, SUM(i.balance) AS balance FROM student_fee_invoices i JOIN classes c ON c.id = i.class_id JOIN academic_sessions s ON s.id = i.session_id AND s.is_current = 1 WHERE i.school_id = :schoolId AND i.status <> 'cancelled' GROUP BY c.id, c.name, c.sort_order ORDER BY c.sort_order, c.name"),
    tenantQuery<{ method: string; amount: string }>('SELECT method, SUM(amount - refunded) AS amount FROM payments WHERE school_id = :schoolId AND paid_on >= :month GROUP BY method ORDER BY amount DESC', { month }),
  ]);
  return { ...owed!, collectedToday: got!.today, collectedThisMonth: got!.month, byClass, byMethod };
}

/** PDFs can hold PNG and JPEG pictures only. Without a usable logo the receipt draws an emblem. */
async function receiptLogo(id: string | null) {
  const file = id ? await StoredFile.findByPk(id) : null;
  if (!file || !['image/png', 'image/jpeg'].includes(file.mimeType)) return null;
  try {
    return await buffer(await storage.get(file.storageKey));
  } catch (error) {
    logger.warn({ err: error, fileId: file.id }, 'The logo could not be read for a receipt');
    return null;
  }
}
export async function sendReceipt(auth: AuthContext, id: string, res: Response) {
  type Named = { name: string };
  type Full = Awaited<ReturnType<typeof findPayment>> & { student: { id: string; fullName: string; admissionNumber: string }; receiver: Named | null; allocations: { amount: string; invoice: { id: string; invoiceNumber: string; title: string } }[] };
  const payment = (await findPayment(auth, id)) as Full;
  const school = found(await School.findByPk(requireSchoolId('receipt')));
  // The class the fee was billed for, which may differ from today's class.
  const billed = payment.allocations.length ? await FeeInvoice.findByPk(payment.allocations[0]!.invoice.id, { attributes: ['sessionId'] }) : null;
  const [enrollment, logo] = await Promise.all([
    StudentEnrollment.findOne({ where: { studentId: payment.student.id, ...(billed ? { sessionId: billed.sessionId } : {}) }, include: [{ association: 'class' }, { association: 'section' }, { association: 'session' }], order: [['enrolledOn', 'DESC']] }) as unknown as Promise<{ class: Named; section: Named | null; session: Named } | null>,
    receiptLogo(school.logoFileId),
  ]);
  const doc = new PDFDocument({ size: 'A5', margin: 0, info: { Title: `Receipt ${payment.receiptNumber}`, Author: school.name } });
  drawReceipt(doc, {
    school: { name: school.name, address: [school.addressLine, school.city, school.state, school.postalCode].filter(Boolean).join(', '), contact: [school.phone, school.email].filter(Boolean).join('  |  '), brandColor: school.brandColor, currency: school.currency, locale: school.locale, logo },
    receiptNumber: payment.receiptNumber, paidOn: payment.paidOn, reference: payment.reference, receivedBy: payment.receiver?.name ?? null,
    method: payment.method === 'razorpay' ? 'Online (Razorpay)' : payment.method.replaceAll('_', ' ').replace(/^./, (m) => m.toUpperCase()),
    student: { name: payment.student.fullName, admissionNumber: payment.student.admissionNumber, className: enrollment ? [enrollment.class.name, enrollment.section?.name].filter(Boolean).join(', section ') : null, session: enrollment?.session.name ?? null },
    lines: payment.allocations.map((a) => ({ title: a.invoice.title, invoiceNumber: a.invoice.invoiceNumber, amount: a.amount })),
    advance: payment.unallocated, amount: payment.amount, refunded: payment.refunded,
  });
  // Sent only after drawing worked, so an error can still be answered properly.
  res.type('application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="${payment.receiptNumber}.pdf"`);
  res.setHeader('Cache-Control', 'private, no-store');
  doc.pipe(res);
  await endPdf(doc, res);
}
