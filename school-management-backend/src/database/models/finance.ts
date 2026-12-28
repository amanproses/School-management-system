import { c, defineModel } from '../define.ts';
import { AcademicSession, SchoolClass } from './academic.ts';
import { User } from './core.ts';
import { Student } from './people.ts';

const required = { tenancy: 'required' } as const;

export const FeeCategory = defineModel('FeeCategory', 'fee_categories', {
  name: c.str(100), description: c.opt(c.str(255)), isActive: c.bool(true),
}, required);
export const FeeStructure = defineModel('FeeStructure', 'fee_structures', {
  sessionId: c.ref(), classId: c.ref(), name: c.str(100), totalAmount: c.dec(), isActive: c.bool(true),
}, required);
export const FeeStructureItem = defineModel('FeeStructureItem', 'fee_structure_items', {
  structureId: c.ref(), categoryId: c.ref(), amount: c.dec(),
}, required);
export const FeeInstallment = defineModel('FeeInstallment', 'fee_installments', {
  structureId: c.ref(), name: c.str(60), dueOn: c.date(), amount: c.dec(), sortOrder: c.def(c.int(), 0),
}, required);

FeeStructure.belongsTo(AcademicSession, { as: 'session', foreignKey: 'sessionId' });
FeeStructure.belongsTo(SchoolClass, { as: 'class', foreignKey: 'classId' });
FeeStructure.hasMany(FeeStructureItem, { as: 'items', foreignKey: 'structureId' });
FeeStructure.hasMany(FeeInstallment, { as: 'installments', foreignKey: 'structureId' });
FeeStructureItem.belongsTo(FeeCategory, { as: 'category', foreignKey: 'categoryId' });

export const INVOICE_STATUS = ['pending', 'partially_paid', 'paid', 'overdue', 'cancelled', 'waived'] as const;
export const PAYMENT_METHODS = ['cash', 'cheque', 'bank_transfer', 'razorpay'] as const;
export interface RefundPart { allocationId: string | null; amount: string }

/** A standing discount, taken off every invoice created for the student in that session. */
export const FeeDiscount = defineModel('FeeDiscount', 'fee_discounts', { studentId: c.ref(), sessionId: c.ref(), name: c.str(100), kind: c.oneOf(['percent', 'amount']), value: c.dec(), reason: c.opt(c.str(500)), isActive: c.bool(true) }, required);
export const FeeInvoice = defineModel('FeeInvoice', 'student_fee_invoices', {
  invoiceNumber: c.str(30), studentId: c.ref(), sessionId: c.ref(), classId: c.ref(), structureId: c.opt(c.ref()), sourceKey: c.opt(c.str(100)), title: c.str(160), issuedOn: c.date(), dueOn: c.date(),
  subtotal: c.dec(), discount: c.def(c.dec(), '0.00'), total: c.dec(), paid: c.def(c.dec(), '0.00'), waived: c.def(c.dec(), '0.00'), balance: c.dec(), status: c.oneOf(INVOICE_STATUS, 'pending'), discountReason: c.opt(c.str(500)), closedReason: c.opt(c.str(500)),
}, required);
export const FeeInvoiceItem = defineModel('FeeInvoiceItem', 'student_fee_invoice_items', { invoiceId: c.ref(), categoryId: c.opt(c.ref()), description: c.str(160), amount: c.dec() }, required);
/** Money received. The receipt number is given here, so a payment without a receipt cannot exist. */
export const Payment = defineModel('Payment', 'payments', {
  receiptNumber: c.str(30), studentId: c.ref(), amount: c.dec(), refunded: c.def(c.dec(), '0.00'), /** Received but not used for an invoice */ unallocated: c.def(c.dec(), '0.00'), method: c.oneOf(PAYMENT_METHODS), paidOn: c.date(), reference: c.opt(c.str(100)), note: c.opt(c.str(255)),
  receivedBy: c.opt(c.ref()), gatewayPaymentId: c.opt(c.str(60)),
}, required);
export const PaymentAllocation = defineModel('PaymentAllocation', 'payment_allocations', { paymentId: c.ref(), invoiceId: c.ref(), amount: c.dec(), refunded: c.def(c.dec(), '0.00') }, required);
export const Refund = defineModel('Refund', 'refunds', { paymentId: c.ref(), amount: c.dec(), reason: c.str(500), reference: c.opt(c.str(100)), status: c.oneOf(['pending', 'processed', 'failed'], 'processed'), refundedBy: c.opt(c.ref()), gatewayRefundId: c.opt(c.str(60)), parts: c.json<RefundPart[]>() }, required);
export const GatewayOrder = defineModel('GatewayOrder', 'gateway_orders', { orderId: c.str(60), studentId: c.ref(), userId: c.ref(), amount: c.dec(), currency: c.str(3), invoiceIds: c.json<string[]>(), status: c.oneOf(['created', 'paid'], 'created'), paymentId: c.opt(c.ref()) }, required);
export const GatewayEvent = defineModel('GatewayEvent', 'gateway_events', { gateway: c.str(30), eventId: c.str(100), type: c.str(60) }, { tenancy: 'none', updatedAt: false });

FeeDiscount.belongsTo(Student, { as: 'student', foreignKey: 'studentId' });
FeeDiscount.belongsTo(AcademicSession, { as: 'session', foreignKey: 'sessionId' });
FeeInvoice.belongsTo(Student, { as: 'student', foreignKey: 'studentId' });
FeeInvoice.belongsTo(AcademicSession, { as: 'session', foreignKey: 'sessionId' });
FeeInvoice.belongsTo(SchoolClass, { as: 'class', foreignKey: 'classId' });
FeeInvoice.hasMany(FeeInvoiceItem, { as: 'items', foreignKey: 'invoiceId' });
FeeInvoice.hasMany(PaymentAllocation, { as: 'allocations', foreignKey: 'invoiceId' });
Payment.belongsTo(Student, { as: 'student', foreignKey: 'studentId' });
Payment.belongsTo(User, { as: 'receiver', foreignKey: 'receivedBy' });
Payment.hasMany(PaymentAllocation, { as: 'allocations', foreignKey: 'paymentId' });
Payment.hasMany(Refund, { as: 'refunds', foreignKey: 'paymentId' });
PaymentAllocation.belongsTo(FeeInvoice, { as: 'invoice', foreignKey: 'invoiceId' });
PaymentAllocation.belongsTo(Payment, { as: 'payment', foreignKey: 'paymentId' });
Refund.belongsTo(Payment, { as: 'payment', foreignKey: 'paymentId' });
