import type { Request } from 'express';
import { UniqueConstraintError } from 'sequelize';
import { z } from 'zod';
import { inTransaction } from '../../database/connection.ts';
import { FeeInvoice, GatewayEvent, GatewayOrder, Payment, Refund, School } from '../../database/models/index.ts';
import type { AuthContext } from '../../shared/auth-context.ts';
import { requireSchoolId, runAsPlatform, runAsSchool } from '../../shared/context.ts';
import { badRequest, found, notFound, unprocessable } from '../../shared/errors.ts';
import { money, sum } from '../../shared/money.ts';
import { today } from '../../shared/person.ts';
import { fromPaise, gateway, validCheckout, validWebhook, type GatewayPayment } from '../../shared/razorpay.ts';
import { uuid } from '../../shared/uuid.ts';
import { findStudent } from '../students/student-scope.ts';
import { finishRefund, receive } from './payments.service.ts';

export const checkoutSchema = z.object({ studentId: z.uuid(), invoiceIds: z.array(z.uuid()).min(1, 'Choose what to pay').max(50) });
/** The amount comes from the balances in the database. The browser never sends one. */
export async function startCheckout(auth: AuthContext, { studentId, invoiceIds }: z.output<typeof checkoutSchema>) {
  const student = await findStudent(auth, studentId);
  const ids = [...new Set(invoiceIds)];
  const invoices = await FeeInvoice.findAll({ where: { id: ids, studentId } });
  if (invoices.length !== ids.length) throw notFound('Invoice');
  const amount = money(sum(invoices.map((i) => i.balance)));
  if (!Number(amount)) throw unprocessable('These invoices are already paid');
  const school = found(await School.findByPk(requireSchoolId('checkout')));
  const orderId = await gateway.createOrder({ amount, currency: school.currency, receipt: uuid() });
  await GatewayOrder.create({ orderId, studentId, userId: auth.userId, amount, currency: school.currency, invoiceIds: ids });
  return { orderId, amount, currency: school.currency, keyId: gateway.keyId, schoolName: school.name, description: `Fees of ${student.fullName}`, payer: { name: auth.name, email: auth.email } };
}
/** Settles an order once, whether the browser or the webhook brings the news first. */
const settle = (p: GatewayPayment) =>
  inTransaction(async () => {
    const order = found(await GatewayOrder.findOne({ where: { orderId: p.orderId }, lock: true }), 'Order');
    if (order.status === 'paid' || (await Payment.findOne({ where: { gatewayPaymentId: p.id } }))) return found(await Payment.findOne({ where: { gatewayPaymentId: p.id } }) ?? (await Payment.findByPk(order.paymentId!)));
    if (p.status !== 'captured') throw unprocessable('The payment is not complete yet');
    if (p.amount !== order.amount || p.currency !== order.currency) throw unprocessable('The payment does not match the order');
    // The money has arrived, so it is always recorded. If the invoices were paid at the counter meanwhile, the rest is kept as an advance.
    const payment = await receive({ studentId: order.studentId, amount: p.amount, method: 'razorpay', paidOn: today(), reference: p.id, receivedBy: null, gatewayPaymentId: p.id, invoiceIds: order.invoiceIds }, true);
    await order.update({ status: 'paid', paymentId: payment.id });
    return payment;
  });
export const verifySchema = z.object({ orderId: z.string().max(60), paymentId: z.string().max(60), signature: z.string().max(200) });
export async function verifyCheckout(auth: AuthContext, input: z.output<typeof verifySchema>) {
  found(await GatewayOrder.findOne({ where: { orderId: input.orderId, userId: auth.userId } }), 'Order');
  if (!validCheckout(input.orderId, input.paymentId, input.signature)) throw badRequest('The payment could not be verified');
  const paid = await gateway.fetchPayment(input.paymentId);
  if (paid.orderId !== input.orderId) throw badRequest('The payment could not be verified');
  const payment = await settle(paid);
  return { id: payment.id, receiptNumber: payment.receiptNumber, amount: payment.amount };
}

const eventSchema = z.object({
  event: z.string(),
  payload: z.object({
    payment: z.object({ entity: z.object({ id: z.string(), order_id: z.string().nullish(), amount: z.number(), currency: z.string(), status: z.string() }) }).optional(),
    refund: z.object({ entity: z.object({ id: z.string(), notes: z.unknown() }) }).optional(),
  }),
});
/** Razorpay repeats an event until it gets a success answer. The event is stored together with its effect, so a failure leaves neither. */
const timezoneOf = async (schoolId: string) => (await School.findByPk(schoolId, { attributes: ['timezone'] }))?.timezone;
export async function webhook(req: Request) {
  if (!validWebhook((req as Request & { rawBody?: Buffer }).rawBody ?? Buffer.alloc(0), req.get('x-razorpay-signature') ?? '')) throw badRequest('Signature is not valid');
  const { event, payload } = eventSchema.parse(req.body);
  const eventId = z.string().min(1).max(100).parse(req.get('x-razorpay-event-id'));
  await inTransaction(async () => {
    try {
      await GatewayEvent.create({ gateway: 'razorpay', eventId, type: event.slice(0, 60) });
    } catch (error) {
      if (error instanceof UniqueConstraintError) return;
      throw error;
    }
    const paid = payload.payment?.entity;
    if (event === 'payment.captured' && paid?.order_id) {
      const order = await runAsPlatform(() => GatewayOrder.findOne({ where: { orderId: paid.order_id! } }));
      if (order) await runAsSchool(order.schoolId, async () => settle({ id: paid.id, orderId: order.orderId, amount: fromPaise(paid.amount), currency: paid.currency, status: paid.status }), await timezoneOf(order.schoolId));
    }
    const refunded = payload.refund?.entity;
    if ((event === 'refund.processed' || event === 'refund.failed') && refunded) {
      const id = z.object({ refundId: z.uuid() }).safeParse(refunded.notes).data?.refundId;
      const refund = id ? await runAsPlatform(() => Refund.findByPk(id)) : null;
      if (refund) await runAsSchool(refund.schoolId, () => finishRefund(refund.id, event === 'refund.processed' ? 'processed' : 'failed', refunded.id), await timezoneOf(refund.schoolId));
    }
  });
  return { received: true };
}
