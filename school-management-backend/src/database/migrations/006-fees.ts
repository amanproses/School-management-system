import { migration, table, tenantFk, tenantTable } from './helpers.ts';

const money = (...names: string[]) => names.map((n) => `${n} DECIMAL(12,2) NOT NULL DEFAULT 0`);
export default migration('006-fees', [
  tenantTable('fee_discounts', [
    'student_id {id} NOT NULL', 'session_id {id} NOT NULL', 'name VARCHAR(100) NOT NULL', 'kind VARCHAR(30) NOT NULL', 'value DECIMAL(12,2) NOT NULL', 'reason VARCHAR(500)', 'is_active TINYINT(1) NOT NULL DEFAULT 1',
    'UNIQUE KEY uq_fee_discounts (school_id, student_id, session_id, name)', tenantFk('fee_discounts', 'student_id', 'students'), tenantFk('fee_discounts', 'session_id', 'academic_sessions'),
    "CONSTRAINT ck_fee_discounts_value CHECK (value > 0 AND (kind <> 'percent' OR value <= 100))",
  ]),
  tenantTable('student_fee_invoices', [
    'invoice_number VARCHAR(30) NOT NULL', 'student_id {id} NOT NULL', 'session_id {id} NOT NULL', 'class_id {id} NOT NULL', 'structure_id {id}', 'source_key VARCHAR(100)', 'title VARCHAR(160) NOT NULL', 'issued_on DATE NOT NULL', 'due_on DATE NOT NULL',
    ...money('subtotal', 'discount', 'total', 'paid', 'waived', 'balance'), "status VARCHAR(30) NOT NULL DEFAULT 'pending'", 'discount_reason VARCHAR(500)', 'closed_reason VARCHAR(500)',
    'UNIQUE KEY uq_invoices_number (school_id, invoice_number)',
    // One live invoice for each installment of a student. Cancelling clears the key, so it can be issued again.
    'UNIQUE KEY uq_invoices_source (school_id, student_id, source_key)', 'KEY ix_invoices_status (school_id, status, due_on)',
    tenantFk('student_fee_invoices', 'student_id', 'students'), tenantFk('student_fee_invoices', 'session_id', 'academic_sessions'), tenantFk('student_fee_invoices', 'class_id', 'classes'), tenantFk('student_fee_invoices', 'structure_id', 'fee_structures'),
    'CONSTRAINT ck_invoices_amounts CHECK (discount >= 0 AND paid >= 0 AND waived >= 0 AND balance >= 0 AND total = subtotal - discount AND balance = total - paid - waived)',
  ]),
  tenantTable('student_fee_invoice_items', ['invoice_id {id} NOT NULL', 'category_id {id}', 'description VARCHAR(160) NOT NULL', 'amount DECIMAL(12,2) NOT NULL', tenantFk('student_fee_invoice_items', 'invoice_id', 'student_fee_invoices'), tenantFk('student_fee_invoice_items', 'category_id', 'fee_categories')]),
  tenantTable('payments', [
    'receipt_number VARCHAR(30) NOT NULL', 'student_id {id} NOT NULL', ...money('amount', 'refunded', 'unallocated'), 'method VARCHAR(30) NOT NULL', 'paid_on DATE NOT NULL', 'reference VARCHAR(100)', 'note VARCHAR(255)', 'received_by {id}', 'gateway_payment_id VARCHAR(60)',
    'UNIQUE KEY uq_payments_receipt (school_id, receipt_number)', 'UNIQUE KEY uq_payments_gateway (gateway_payment_id)', 'KEY ix_payments_date (school_id, paid_on)', tenantFk('payments', 'student_id', 'students'),
    'CONSTRAINT ck_payments_amounts CHECK (amount > 0 AND refunded >= 0 AND refunded <= amount AND unallocated >= 0)',
  ]),
  tenantTable('payment_allocations', [
    'payment_id {id} NOT NULL', 'invoice_id {id} NOT NULL', ...money('amount', 'refunded'), 'UNIQUE KEY uq_allocations (school_id, payment_id, invoice_id)',
    tenantFk('payment_allocations', 'payment_id', 'payments'), tenantFk('payment_allocations', 'invoice_id', 'student_fee_invoices'), 'CONSTRAINT ck_allocations_amounts CHECK (amount > 0 AND refunded >= 0 AND refunded <= amount)',
  ]),
  tenantTable('refunds', [
    'payment_id {id} NOT NULL', 'amount DECIMAL(12,2) NOT NULL', 'reason VARCHAR(500) NOT NULL', 'reference VARCHAR(100)', "status VARCHAR(30) NOT NULL DEFAULT 'processed'", 'refunded_by {id}', 'gateway_refund_id VARCHAR(60)', 'parts JSON NOT NULL',
    tenantFk('refunds', 'payment_id', 'payments'), 'CONSTRAINT ck_refunds_amount CHECK (amount > 0)',
  ]),
  tenantTable('gateway_orders', [
    'order_id VARCHAR(60) NOT NULL', 'student_id {id} NOT NULL', 'user_id {id} NOT NULL', 'amount DECIMAL(12,2) NOT NULL', 'currency CHAR(3) NOT NULL', 'invoice_ids JSON NOT NULL', "status VARCHAR(30) NOT NULL DEFAULT 'created'", 'payment_id {id}',
    'UNIQUE KEY uq_gateway_orders (order_id)', tenantFk('gateway_orders', 'student_id', 'students'), tenantFk('gateway_orders', 'payment_id', 'payments'),
  ]),
  // Webhooks arrive without a school, so this table has none. The school comes from the order.
  table('gateway_events', ['gateway VARCHAR(30) NOT NULL', 'event_id VARCHAR(100) NOT NULL', 'type VARCHAR(60) NOT NULL', 'UNIQUE KEY uq_gateway_events (gateway, event_id)'], { appendOnly: true }),
], ['fee_discounts', 'student_fee_invoices', 'student_fee_invoice_items', 'payments', 'payment_allocations', 'refunds', 'gateway_orders', 'gateway_events']);
