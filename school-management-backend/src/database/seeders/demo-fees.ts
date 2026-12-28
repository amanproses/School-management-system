import { generate } from '../../modules/fees/billing.service.ts';
import { receive } from '../../modules/fees/payments.service.ts';
import { money } from '../../shared/money.ts';
import { FeeDiscount, FeeInvoice, FeeStructure, User } from '../models/index.ts';

/** Invoices for every class, most of them paid. Runs once for each school. */
export async function seedDemoFees() {
  if ((await FeeInvoice.count()) > 0) return false;
  const structures = await FeeStructure.findAll({ where: { isActive: true }, order: [['createdAt', 'ASC']] });
  if (!structures.length) return false;
  for (const s of structures) await generate({ structureId: s.id }).catch((error: unknown) => { if ((error as { status?: number }).status !== 422) throw error; });
  const clerk = await User.findOne({ where: { name: 'Demo Accountant' } });
  const invoices = await FeeInvoice.findAll({ order: [['invoiceNumber', 'ASC']] });
  const students = [...new Set(invoices.map((i) => i.studentId))];
  const now = Date.now();
  for (const [n, studentId] of students.entries()) {
    // Eight in ten families are up to date, one paid in part, one has paid nothing.
    if (n % 10 === 4) continue;
    for (const [k, invoice] of invoices.filter((i) => i.studentId === studentId).entries()) {
      const partial = n % 10 === 7 && k > 0;
      const paidOn = new Date(Math.min(now, Date.parse(invoice.dueOn)) - (n % 9) * 86_400_000).toISOString().slice(0, 10);
      const method = (['cash', 'bank_transfer', 'cheque'] as const)[(n + k) % 3]!;
      await receive({ studentId, amount: partial ? money(Number(invoice.balance) / 2) : invoice.balance, method, reference: method === 'cash' ? null : `DEMO${1000 + n * 3 + k}`, paidOn, receivedBy: clerk?.id ?? null, invoiceIds: [invoice.id] }, false);
    }
  }
  const first = invoices[0]!;
  await FeeDiscount.create({ studentId: first.studentId, sessionId: first.sessionId, name: 'Sibling discount', kind: 'percent', value: '10', reason: 'Two children at the school' });
  return true;
}
