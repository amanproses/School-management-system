import { createHmac } from 'node:crypto';
import request from 'supertest';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app.ts';
import { AcademicSession, FeeCategory, FeeInstallment, FeeInvoice, FeeStructure, FeeStructureItem, GatewayOrder, Parent, Payment, Refund, SchoolClass, Section } from '../../src/database/models/index.ts';
import { discountOn, figures, splitItems } from '../../src/modules/fees/billing.service.ts';
import { runAsSchool } from '../../src/shared/context.ts';
import { today } from '../../src/shared/person.ts';
import { gateway } from '../../src/shared/razorpay.ts';
import { makeSchool, signIn, unique, type TestSchool } from '../helpers/factory.ts';

type Session = Awaited<ReturnType<typeof signIn>>;
type Json = Record<string, never> & { id: string };
let school: TestSchool, admin: Session, clerk: Session, parent: Session;
let session: string, cls: string, section: string, structure: string, category: string, parentRow: string;
const shift = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
const inSchool = <T>(fn: () => Promise<T>) => runAsSchool(school.id, fn);
const ok = async (r: PromiseLike<{ status: number; body: { data: unknown; error?: unknown } }>) => { const res = await r; expect([res.status < 300, res.body.error]).toEqual([true, undefined]); return res.body.data as Json; };
const withKey = (who: Session, path: string, body: object, key: string = crypto.randomUUID()) => who.request('post', path).set('Idempotency-Key', key).send(body);
const pay = (studentId: string, amount: string, over: object = {}, key?: string) => withKey(clerk, '/fees/payments', { studentId, amount, method: 'cash', ...over }, key);
const invoicesOf = (studentId: string) => inSchool(() => FeeInvoice.findAll({ where: { studentId }, order: [['dueOn', 'ASC']] }));
const tally = async (studentId: string) => (await invoicesOf(studentId)).map((i) => [i.paid, i.balance, i.status]);

async function addStudent(withParent = false) {
  const res = await ok(admin.post('/students', { firstName: unique('Kid'), sessionId: session, sectionId: section, guardian: withParent ? { relation: 'mother', parentId: parentRow } : { relation: 'mother', parent: { name: 'Demo Mother', phone: '+91 9000000001' } } }));
  return res.id;
}
beforeAll(async () => {
  school = await makeSchool();
  [admin, clerk, parent] = [await signIn(school, ['school_admin']), await signIn(school, ['accountant']), await signIn(school, ['parent'], 'parent')];
  await inSchool(async () => {
    session = (await AcademicSession.create({ name: 'Now', startsOn: shift(-100), endsOn: shift(200), isCurrent: true })).id;
    cls = (await SchoolClass.create({ name: 'Class 1', code: 'C1' })).id;
    section = (await Section.create({ classId: cls, name: 'A' })).id;
    category = (await FeeCategory.create({ name: 'Tuition' })).id;
    const second = (await FeeCategory.create({ name: 'Books' })).id;
    structure = (await FeeStructure.create({ sessionId: session, classId: cls, name: 'Annual', totalAmount: '1000.00' })).id;
    await FeeStructureItem.bulkCreate([{ structureId: structure, categoryId: category, amount: '900.00' }, { structureId: structure, categoryId: second, amount: '100.00' }]);
    await FeeInstallment.bulkCreate([{ structureId: structure, name: 'Term 1', dueOn: shift(-30), amount: '333.33', sortOrder: 0 }, { structureId: structure, name: 'Term 2', dueOn: shift(30), amount: '333.33', sortOrder: 1 }, { structureId: structure, name: 'Term 3', dueOn: shift(90), amount: '333.34', sortOrder: 2 }]);
    parentRow = (await Parent.create({ name: 'P', phone: '+91 9000000002', userId: parent.user.id })).id;
  });
});
afterEach(() => void vi.restoreAllMocks());

describe('calculation', () => {
  it('keeps every paisa', () => {
    const items = [{ amount: '333.33' }, { amount: '333.33' }, { amount: '333.34' }];
    const parts = splitItems(items, '100.00');
    expect(parts).toEqual(['33.33', '33.33', '33.34']);
    expect(discountOn('99.99', [{ kind: 'percent', value: '12.5', name: 'a' }])).toBe('12.50');
    expect(discountOn('100', [{ kind: 'percent', value: '60', name: 'a' }, { kind: 'amount', value: '70', name: 'b' }])).toBe('100.00');
  });
  it('derives the status', () => {
    const of = (over: object) => figures({ subtotal: '100', discount: '0', paid: '0', waived: '0', dueOn: shift(5), ...over }).status;
    expect([of({}), of({ paid: '10' }), of({ paid: '100' }), of({ dueOn: shift(-1) }), of({ paid: '10', dueOn: shift(-1) }), of({ paid: '10', waived: '90' }), of({ dueOn: today() })]).toEqual(['pending', 'partially_paid', 'paid', 'overdue', 'overdue', 'waived', 'pending']);
  });
});

describe('invoices', () => {
  it('come with enrolment for the terms ahead, and the rest once by hand', async () => {
    const id = await addStudent();
    expect((await invoicesOf(id)).map((i) => i.title)).toEqual(['Annual, Term 2', 'Annual, Term 3']);
    const both = await Promise.all([1, 2].map(() => clerk.post('/fees/invoices/generate', { structureId: structure })));
    expect(both.map((x) => x.status)).toEqual([200, 200]);
    const all = await invoicesOf(id);
    expect(all.map((i) => [i.title, i.status])).toEqual([['Annual, Term 1', 'overdue'], ['Annual, Term 2', 'pending'], ['Annual, Term 3', 'pending']]);
    const detail = await ok(clerk.get(`/fees/invoices/${all[0]!.id}`));
    expect((detail.items as unknown as { amount: string }[]).map((i) => i.amount).sort()).toEqual(['300.00', '33.33']);
    expect((await clerk.put(`/fee-setup/structures/${structure}`, { sessionId: session, classId: cls, name: 'Annual', items: [{ categoryId: category, amount: '5' }], installments: [{ name: 'One', dueOn: shift(9), amount: '5' }] })).body.error.message).toContain('already created');
  });
  it('apply standing discounts, single discounts, waivers and cancelling', async () => {
    const id = await addStudent();
    await ok(clerk.post('/fees/discounts', { studentId: id, sessionId: session, name: 'Sibling', kind: 'percent', value: '10' }));
    expect((await clerk.post('/fees/discounts', { studentId: id, sessionId: session, name: 'Too much', kind: 'percent', value: '101' })).status).toBe(422);
    await ok(clerk.post('/fees/invoices/generate', { structureId: structure, installments: ['Term 1'], studentId: id }));
    const [one, two, three] = await invoicesOf(id);
    expect([one!.discount, one!.total, one!.discountReason]).toEqual(['33.33', '300.00', 'Sibling']);
    const act = (who: Session, invoice: { id: string }, action: string, body: object) => who.post(`/fees/invoices/${invoice.id}/${action}`, body);
    expect((await ok(act(clerk, two!, 'discount', { amount: '100', reason: 'Hardship' })))).toMatchObject({ total: '233.33', balance: '233.33' });
    expect((await act(clerk, two!, 'waive', { reason: 'Hardship' })).status).toBe(403);
    await ok(pay(id, '100', { invoiceIds: [two!.id] }));
    expect((await act(clerk, two!, 'discount', { amount: '300', reason: 'Hardship' })).status).toBe(422);
    expect((await act(admin, two!, 'cancel', { reason: 'Mistake' })).status).toBe(422);
    expect(await ok(act(admin, two!, 'waive', { reason: 'Hardship' }))).toMatchObject({ status: 'waived', balance: '0.00', paid: '100.00', waived: '133.33' });
    expect(await ok(act(admin, three!, 'cancel', { reason: 'Mistake' }))).toMatchObject({ status: 'cancelled', balance: '0.00' });
    expect(await ok(clerk.post('/fees/invoices/generate', { structureId: structure, installments: ['Term 3'], studentId: id }))).toEqual({ created: 1, skipped: 0 });
  });
});

describe('payments', () => {
  it('cover the oldest invoice first, give a receipt and never take too much', async () => {
    const id = await addStudent();
    const first = await ok(pay(id, '400'));
    expect(first.receiptNumber).toMatch(/^RCT\d{5}$/);
    expect(await tally(id)).toEqual([['333.33', '0.00', 'paid'], ['66.67', '266.67', 'partially_paid']]);
    expect((await pay(id, '266.68')).body.error.message).toBe('Only 266.67 is owed');
    expect((await pay(id, '10', { method: 'cheque' })).status).toBe(400);
    expect((await pay(id, '-5')).status).toBe(400);
    expect((await pay(id, '5', { paidOn: shift(2) })).status).toBe(400);
    const pdf = await clerk.get(`/fees/payments/${first.id}/receipt`);
    expect([pdf.status, pdf.headers['content-type'], (pdf.body as Buffer).subarray(0, 4).toString()]).toEqual([200, 'application/pdf', '%PDF']);
    expect((await parent.get(`/fees/payments/${first.id}/receipt`)).status).toBe(404);
    expect((await withKey(parent, '/fees/payments', { studentId: id, amount: '1', method: 'cash' })).status).toBe(403);
  });
  it('count a repeated request once, also when both arrive together', async () => {
    const id = await addStudent();
    const key = crypto.randomUUID();
    const results = await Promise.all(Array.from({ length: 4 }, () => pay(id, '50', {}, key)));
    expect(new Set(results.map((x) => x.body.data?.receiptNumber)).size).toBe(1);
    expect((await tally(id))[0]).toEqual(['50.00', '283.33', 'partially_paid']);
    expect((await pay(id, '51', {}, key)).status).toBe(409);
    expect((await clerk.post('/fees/payments', { studentId: id, amount: '5', method: 'cash' })).status).toBe(400);
  });
  it('never exceed the balance when several clerks take money at once', async () => {
    const id = await addStudent();
    const results = await Promise.all(Array.from({ length: 5 }, () => pay(id, '300')));
    expect(results.map((x) => x.status).sort()).toEqual([201, 201, 422, 422, 422]);
    expect(await tally(id)).toEqual([['333.33', '0.00', 'paid'], ['266.67', '66.67', 'partially_paid']]);
    const numbers = await inSchool(() => Payment.findAll({ where: { studentId: id } }));
    expect(new Set(numbers.map((p) => p.receiptNumber)).size).toBe(2);
  });
  it('are refunded with permission, up to what was paid', async () => {
    const id = await addStudent();
    const paid = await ok(pay(id, '400'));
    const refund = (who: Session, amount: string, key?: string) => withKey(who, `/fees/payments/${paid.id}/refund`, { amount, reason: 'Paid by mistake' }, key);
    expect((await refund(clerk, '100')).status).toBe(403);
    const key = crypto.randomUUID();
    expect((await Promise.all([refund(admin, '100', key), refund(admin, '100', key)])).map((x) => x.status)).toEqual([201, 201]);
    expect(await inSchool(() => Refund.count({ where: { paymentId: paid.id } }))).toBe(1);
    expect((await refund(admin, '300.01')).status).toBe(422);
    const total = await inSchool(async () => (await FeeInvoice.findAll({ where: { studentId: id } })).reduce((n, i) => n + Number(i.paid), 0));
    expect(total).toBeCloseTo(300, 2);
    expect(await ok(clerk.get(`/fees/students/${id}`))).toMatchObject({ totals: { billed: '666.67', paid: '300.00', balance: '366.67' } });
  });
});

describe('online payment', () => {
  const sign = (secret: string, text: string) => createHmac('sha256', secret).update(text).digest('hex');
  const hook = (event: object, id: string, secret = 'test_webhook_secret') => {
    const raw = JSON.stringify(event);
    return request(createApp()).post('/api/v1/fees/webhooks/razorpay').set({ 'Content-Type': 'application/json', 'X-Razorpay-Signature': sign(secret, raw), 'X-Razorpay-Event-Id': id }).send(raw);
  };
  const captured = (orderId: string, id: string, amount: number) => ({ event: 'payment.captured', payload: { payment: { entity: { id, order_id: orderId, amount, currency: 'INR', status: 'captured' } } } });
  async function start() {
    const id = await addStudent(true);
    const orderId = unique('order_');
    const create = vi.spyOn(gateway, 'createOrder').mockResolvedValue(orderId);
    const invoices = await invoicesOf(id);
    const order = await ok(parent.post('/fees/checkout', { studentId: id, invoiceIds: invoices.map((i) => i.id), amount: '1' }));
    // The amount sent by the browser is ignored.
    expect([order.amount, create.mock.calls[0]![0].amount]).toEqual(['666.67', '666.67']);
    return { id, orderId, paymentId: unique('pay_'), invoices };
  }
  const verify = (orderId: string, paymentId: string, signature = sign('test_secret', `${orderId}|${paymentId}`)) => parent.post('/fees/checkout/verify', { orderId, paymentId, signature });

  it('counts only after the signature and the payment itself were checked', async () => {
    const { id, orderId, paymentId } = await start();
    const fetched = vi.spyOn(gateway, 'fetchPayment').mockResolvedValue({ id: paymentId, orderId, amount: '666.67', currency: 'INR', status: 'captured' });
    expect((await verify(orderId, paymentId, 'f'.repeat(64))).status).toBe(400);
    expect(fetched).not.toHaveBeenCalled();
    fetched.mockResolvedValueOnce({ id: paymentId, orderId, amount: '1.00', currency: 'INR', status: 'captured' });
    expect((await verify(orderId, paymentId)).status).toBe(422);
    fetched.mockResolvedValueOnce({ id: paymentId, orderId, amount: '666.67', currency: 'INR', status: 'failed' });
    expect((await verify(orderId, paymentId)).status).toBe(422);
    expect((await tally(id)).every(([paid]) => paid === '0.00')).toBe(true);
    const event = captured(orderId, paymentId, 66667);
    const all = await Promise.all([verify(orderId, paymentId), hook(event, `evt_${orderId}`), hook(event, `evt_${orderId}`), hook(event, `evt2_${orderId}`)]);
    expect(all.map((x) => x.status)).toEqual([200, 200, 200, 200]);
    expect(await inSchool(() => Payment.count({ where: { studentId: id } }))).toBe(1);
    expect((await tally(id)).map((x) => x[2])).toEqual(['paid', 'paid']);
  });
  it('rejects a forged webhook and settles a real one without the browser', async () => {
    const { id, orderId, paymentId } = await start();
    expect((await hook(captured(orderId, paymentId, 66667), `evt_${orderId}`, 'wrong')).status).toBe(400);
    expect((await hook(captured(orderId, paymentId, 66667), `evt_${orderId}`)).status).toBe(200);
    expect((await tally(id)).map((x) => x[2])).toEqual(['paid', 'paid']);
    expect((await inSchool(() => GatewayOrder.findOne({ where: { orderId } })))!.status).toBe('paid');
  });
  it('keeps the extra as an advance when the counter was faster', async () => {
    const { id, orderId, paymentId } = await start();
    await ok(pay(id, '333.33'));
    await hook(captured(orderId, paymentId, 66667), `evt_${orderId}`);
    const online = await inSchool(() => Payment.findOne({ where: { gatewayPaymentId: paymentId } }));
    expect([online!.amount, online!.unallocated]).toEqual(['666.67', '333.33']);
  });
  it('refuses invoices of another family', async () => {
    const stranger = await addStudent();
    const [invoice] = await invoicesOf(stranger);
    expect((await parent.post('/fees/checkout', { studentId: stranger, invoiceIds: [invoice!.id] })).status).toBe(404);
    const own = await addStudent(true);
    expect((await parent.post('/fees/checkout', { studentId: own, invoiceIds: [invoice!.id] })).status).toBe(404);
  });
  it('puts the money back on the invoice only when Razorpay accepts the refund', async () => {
    const { id, orderId, paymentId } = await start();
    await hook(captured(orderId, paymentId, 66667), `evt_${orderId}`);
    const payment = (await inSchool(() => Payment.findOne({ where: { gatewayPaymentId: paymentId } })))!;
    const refund = (key?: string) => withKey(admin, `/fees/payments/${payment.id}/refund`, { amount: '100', reason: 'Left the school' }, key);
    const send = vi.spyOn(gateway, 'refund').mockRejectedValueOnce({ statusCode: 400 });
    expect((await refund()).status).toBe(422);
    expect((await tally(id)).map((x) => x[1])).toEqual(['0.00', '0.00']);
    send.mockRejectedValueOnce(new Error('socket hang up'));
    const key = crypto.randomUUID();
    expect((await refund(key)).body.data.status).toBe('pending');
    expect((await refund(key)).body.data.status).toBe('pending');
    expect(send).toHaveBeenCalledTimes(2);
    const waiting = (await inSchool(() => Refund.findOne({ where: { paymentId: payment.id, status: 'pending' } })))!;
    vi.spyOn(gateway, 'findRefund').mockResolvedValue({ id: 'rfnd_1', status: 'processed' });
    expect((await admin.post(`/fees/refunds/${waiting.id}/check`)).body.data.status).toBe('processed');
    expect((await inSchool(() => Payment.findByPk(payment.id)))!.refunded).toBe('100.00');
  });
});

describe('visibility', () => {
  it('shows a parent only the fees of their children, and teachers none', async () => {
    const mine = await addStudent(true);
    const other = await addStudent();
    const seen = (await parent.get('/fees/invoices?pageSize=100')).body.data as { studentId: string }[];
    expect(seen.some((i) => i.studentId === mine)).toBe(true);
    expect(seen.some((i) => i.studentId === other)).toBe(false);
    expect((await parent.get(`/fees/students/${other}`)).status).toBe(404);
    expect((await (await signIn(school, ['teacher'])).get('/fees/invoices')).status).toBe(403);
    expect(await ok(clerk.get('/fees/summary'))).toMatchObject({ byClass: [{ className: 'Class 1' }] });
  });
});
