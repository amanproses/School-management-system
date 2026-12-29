import { AcademicSession, FeeDiscount, FeeInvoice, Payment, Refund, Student } from '../../database/models/index.ts';
import { z } from 'zod';
import { crudRoutes } from '../../shared/crud.ts';
import { found, unprocessable } from '../../shared/errors.ts';
import { gridRoutes } from '../../shared/grid/export.ts';
import { createRouter, idParams } from '../../shared/http/router.ts';
import { idempotent } from '../../shared/idempotency.ts';
import { amountSchema } from '../../shared/money.ts';
import { text } from '../../shared/person.ts';
import { ownedByStudentScope } from '../students/student-scope.ts';
import * as billing from './billing.service.ts';
import * as online from './online.service.ts';
import * as payments from './payments.service.ts';

export const feeRoutes = createRouter('/fees');
const r = feeRoutes;
const view = { access: 'school', permission: 'fee.view' } as const;
const create = { access: 'school', permission: 'fee.create' } as const;
const waive = { access: 'school', permission: 'fee.waive', params: idParams, body: billing.reasonSchema } as const;
const student = { fullName: { label: 'Student', type: 'text', path: 'student.fullName', searchable: true }, admissionNumber: { label: 'Admission no.', type: 'text', path: 'student.admissionNumber', searchable: true } } as const;

gridRoutes(r, '/invoices', {
  name: 'invoices', title: 'Fee invoices', model: FeeInvoice, defaultSort: 'dueOn:asc,invoiceNumber:asc', include: [{ association: 'student', paranoid: false }, { association: 'class' }, { association: 'session' }],
  fields: {
    invoiceNumber: { label: 'Invoice', type: 'text', searchable: true }, ...student, className: { label: 'Class', type: 'text', path: 'class.name' }, sessionName: { label: 'Session', type: 'text', path: 'session.name' }, title: { label: 'For', type: 'text', searchable: true }, status: { label: 'Status', type: 'enum' },
    dueOn: { label: 'Due', type: 'date' }, issuedOn: { label: 'Issued', type: 'date' }, total: { label: 'Total', type: 'money' }, discount: { label: 'Discount', type: 'money' }, paid: { label: 'Paid', type: 'money' }, balance: { label: 'Balance', type: 'money' },
  },
  extra: (row) => ({ studentId: row.studentId }),
}, { ...view, scope: async (auth) => { await billing.refreshOverdue(); return ownedByStudentScope(auth); } });
r.post('/invoices', { ...create, body: billing.invoiceSchema, status: 201 }, ({ body }) => billing.createInvoice(body));
r.post('/invoices/generate', { ...create, body: billing.generateSchema }, ({ body }) => billing.generate(body));
r.post('/invoices/transport', { ...create, body: billing.transportBillSchema }, ({ body }) => billing.billTransport(body));
r.get('/invoices/:id', { ...view, params: idParams }, ({ auth, params }) => payments.findInvoice(auth, params.id));
r.post('/invoices/:id/discount', { access: 'school', permission: 'fee.discount', params: idParams, body: billing.discountSchema }, ({ params, body }) => billing.setDiscount(params.id, body));
r.post('/invoices/:id/waive', waive, ({ params, body }) => billing.waive(params.id, body));
r.post('/invoices/:id/cancel', waive, ({ params, body }) => billing.cancel(params.id, body));

crudRoutes(r, {
  path: '/discounts', entity: 'fee_discount', view: 'fee.discount', manage: 'fee.discount',
  schema: z.object({ studentId: z.uuid('Choose a student'), sessionId: z.uuid('Choose a session'), name: z.string().trim().min(1, 'Enter a name').max(100), kind: z.enum(['percent', 'amount']), value: amountSchema, reason: text(500), isActive: z.boolean().default(true) }),
  grid: {
    name: 'fee-discounts', title: 'Fee discounts', model: FeeDiscount, defaultSort: 'fullName:asc', include: [{ association: 'student', paranoid: false }, { association: 'session' }],
    fields: { ...student, name: { label: 'Discount', type: 'text', searchable: true }, kind: { label: 'Kind', type: 'enum' }, value: { label: 'Value', type: 'number' }, sessionName: { label: 'Session', type: 'text', path: 'session.name' }, reason: { label: 'Reason', type: 'text' }, isActive: { label: 'Active', type: 'boolean' } },
    extra: (row) => ({ studentId: row.studentId, sessionId: row.sessionId }),
  },
  check: async (values, current) => {
    const next = { ...current, ...values } as { kind: string; value: string; studentId: string; sessionId: string };
    if (next.kind === 'percent' && Number(next.value) > 100) throw unprocessable('A percentage cannot be more than 100');
    found(await Student.findByPk(next.studentId, { paranoid: false }), 'Student');
    found(await AcademicSession.findByPk(next.sessionId), 'Session');
  },
});
gridRoutes(r, '/payments', {
  name: 'payments', title: 'Payments', model: Payment, defaultSort: 'paidOn:desc,receiptNumber:desc', include: [{ association: 'student', paranoid: false }],
  fields: {
    receiptNumber: { label: 'Receipt', type: 'text', searchable: true }, ...student, paidOn: { label: 'Date', type: 'date' }, amount: { label: 'Amount', type: 'money' }, method: { label: 'Method', type: 'enum' }, refunded: { label: 'Refunded', type: 'money' }, unallocated: { label: 'Advance', type: 'money' }, reference: { label: 'Reference', type: 'text', searchable: true },
  },
  extra: (row) => ({ studentId: row.studentId }),
}, { ...view, scope: ownedByStudentScope });
r.post('/payments', { access: 'school', permission: 'fee.collect', body: payments.collectSchema, status: 201 }, ({ auth, body, req }) => idempotent(req, 'payment', () => payments.collect(auth, body)));
r.get('/payments/:id', { ...view, params: idParams }, ({ auth, params }) => payments.findPayment(auth, params.id));
r.get('/payments/:id/receipt', { ...view, params: idParams }, ({ auth, params, res }) => payments.sendReceipt(auth, params.id, res));
r.post('/payments/:id/refund', { access: 'school', permission: 'fee.refund', params: idParams, body: payments.refundSchema, status: 201 }, async ({ auth, params, body, req }) => {
  let isNew = false;
  const refund = await idempotent(req, 'refund', () => { isNew = true; return payments.startRefund(auth, params.id, body); });
  // Only the request that created the refund sends it. A repeat must never refund twice.
  return { ...refund, status: isNew && refund.status === 'pending' ? await payments.sendRefund(refund.id) : refund.status };
});
r.post('/refunds/:id/check', { access: 'school', permission: 'fee.refund', params: idParams }, async ({ params }) => ({ status: await payments.checkRefund(params.id) }));
gridRoutes(r, '/refunds', {
  name: 'refunds', title: 'Refunds', model: Refund, defaultSort: 'createdAt:desc', include: [{ association: 'payment', include: [{ association: 'student', paranoid: false }] }],
  fields: { receiptNumber: { label: 'Receipt', type: 'text', path: 'payment.receiptNumber', searchable: true }, fullName: { label: 'Student', type: 'text', path: 'payment.student.fullName', searchable: true }, amount: { label: 'Amount', type: 'money' }, reason: { label: 'Reason', type: 'text' }, status: { label: 'Status', type: 'enum' }, createdAt: { label: 'Date', type: 'datetime' } },
}, { access: 'school', permission: 'fee.refund' });
r.get('/students/:id', { ...view, params: idParams }, ({ auth, params }) => payments.account(auth, params.id));
r.get('/summary', { access: 'school', permission: ['fee.collect', 'reports.financial'] }, () => payments.summary());

const pay = { access: 'school', permission: 'fee.pay' } as const;
r.post('/checkout', { ...pay, body: online.checkoutSchema, status: 201 }, ({ auth, body }) => online.startCheckout(auth, body));
r.post('/checkout/verify', { ...pay, body: online.verifySchema }, ({ auth, body }) => online.verifyCheckout(auth, body));
r.post('/webhooks/razorpay', { access: 'public' }, ({ req }) => online.webhook(req));
