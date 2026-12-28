import { createHmac, timingSafeEqual } from 'node:crypto';
import Razorpay from 'razorpay';
import { env } from '../config/env.ts';
import { unprocessable } from './errors.ts';
import { Decimal, money } from './money.ts';

export interface GatewayPayment { id: string; orderId: string; amount: string; currency: string; status: string }
const client = () => {
  if (!gateway.enabled) throw unprocessable('Online payment is not set up for this platform yet');
  return new Razorpay({ key_id: env.RAZORPAY_KEY_ID!, key_secret: env.RAZORPAY_KEY_SECRET });
};
// Razorpay counts in paise.
const paise = (amount: string) => new Decimal(amount).times(100).toNumber();
export const fromPaise = (amount: number | string) => money(new Decimal(amount).div(100));

/** The only place that talks to Razorpay. */
export const gateway = {
  enabled: Boolean(env.RAZORPAY_KEY_ID && env.RAZORPAY_KEY_SECRET),
  keyId: env.RAZORPAY_KEY_ID,
  async createOrder(input: { amount: string; currency: string; receipt: string }) {
    return (await client().orders.create({ amount: paise(input.amount), currency: input.currency, receipt: input.receipt })).id;
  },
  /** Reads the payment from Razorpay, and captures it when the account does not capture by itself. */
  async fetchPayment(id: string): Promise<GatewayPayment> {
    const api = client();
    let p = await api.payments.fetch(id);
    if (p.status === 'authorized') p = await api.payments.capture(id, p.amount, p.currency);
    return { id: p.id, orderId: p.order_id, amount: fromPaise(p.amount), currency: p.currency, status: p.status };
  },
  async refund(paymentId: string, amount: string, refundId: string) {
    const r = await client().payments.refund(paymentId, { amount: paise(amount), notes: { refundId } });
    return { id: r.id, status: r.status };
  },
  async findRefund(paymentId: string, refundId: string) {
    const { items } = await client().payments.fetchMultipleRefund(paymentId, { count: 100 });
    const match = items.find((i) => (i.notes as { refundId?: unknown } | undefined)?.refundId === refundId);
    return match ? { id: match.id, status: match.status as string } : null;
  },
};
const matches = (secret: string, content: string | Buffer, signature: string) => {
  const expected = Buffer.from(createHmac('sha256', secret).update(content).digest('hex'));
  const given = Buffer.from(signature);
  return expected.length === given.length && timingSafeEqual(expected, given);
};
export const validCheckout = (orderId: string, paymentId: string, signature: string) => Boolean(env.RAZORPAY_KEY_SECRET) && matches(env.RAZORPAY_KEY_SECRET!, `${orderId}|${paymentId}`, signature);
export const validWebhook = (body: Buffer, signature: string) => Boolean(env.RAZORPAY_WEBHOOK_SECRET) && matches(env.RAZORPAY_WEBHOOK_SECRET!, body, signature);
