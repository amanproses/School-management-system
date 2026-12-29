export interface Order { orderId: string; amount: string; currency: string; keyId: string; schoolName: string; description: string; payer: { name: string; email: string } }
export interface CheckoutResult { orderId: string; paymentId: string; signature: string }
interface Answer { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }
type Checkout = new (options: object) => { open: () => void };

let script: Promise<void> | undefined;
const load = () => (script ??= new Promise<void>((resolve, reject) => {
  const el = Object.assign(document.createElement("script"), { src: "https://checkout.razorpay.com/v1/checkout.js", async: true, onload: () => resolve() });
  el.onerror = () => { script = undefined; el.remove(); reject(new Error("The payment window could not be loaded. Check your connection and try again.")); };
  document.head.append(el);
}));
/** Opens Razorpay's own window. Resolves to null when the payer closes it. The result proves nothing until the server has verified it. */
export async function payWithRazorpay(order: Order): Promise<CheckoutResult | null> {
  await load();
  const Razorpay = (window as unknown as { Razorpay: Checkout }).Razorpay;
  return new Promise((resolve) => {
    new Razorpay({
      key: order.keyId, order_id: order.orderId, amount: Math.round(Number(order.amount) * 100), currency: order.currency, name: order.schoolName, description: order.description, prefill: order.payer, theme: { color: "#3d5ee1" },
      handler: (a: Answer) => resolve({ orderId: a.razorpay_order_id, paymentId: a.razorpay_payment_id, signature: a.razorpay_signature }), modal: { ondismiss: () => resolve(null) },
    }).open();
  });
}
