import { migration, tenantFk, tenantTable } from './helpers.ts';

const cascade = (from: string) => `${tenantFk(from, 'structure_id', 'fee_structures')} ON DELETE CASCADE`;
export default migration('003-fee-setup', [
  tenantTable('fee_categories', ['name VARCHAR(100) NOT NULL', 'description VARCHAR(255)', 'is_active TINYINT(1) NOT NULL DEFAULT 1', 'UNIQUE KEY uq_fee_categories_name (school_id, name)']),
  tenantTable('fee_structures', [
    'session_id {id} NOT NULL', 'class_id {id} NOT NULL', 'name VARCHAR(100) NOT NULL', 'total_amount DECIMAL(12,2) NOT NULL', 'is_active TINYINT(1) NOT NULL DEFAULT 1',
    'UNIQUE KEY uq_fee_structures (school_id, session_id, class_id, name)', tenantFk('fee_structures', 'session_id', 'academic_sessions'), tenantFk('fee_structures', 'class_id', 'classes'),
    'CONSTRAINT ck_fee_structures_total CHECK (total_amount > 0)',
  ]),
  tenantTable('fee_structure_items', [
    'structure_id {id} NOT NULL', 'category_id {id} NOT NULL', 'amount DECIMAL(12,2) NOT NULL', 'UNIQUE KEY uq_fee_items (school_id, structure_id, category_id)',
    cascade('fee_structure_items'), tenantFk('fee_structure_items', 'category_id', 'fee_categories'), 'CONSTRAINT ck_fee_items_amount CHECK (amount > 0)',
  ]),
  tenantTable('fee_installments', [
    'structure_id {id} NOT NULL', 'name VARCHAR(60) NOT NULL', 'due_on DATE NOT NULL', 'amount DECIMAL(12,2) NOT NULL', 'sort_order INT NOT NULL DEFAULT 0',
    'UNIQUE KEY uq_fee_installments (school_id, structure_id, name)', cascade('fee_installments'), 'CONSTRAINT ck_fee_installments_amount CHECK (amount > 0)',
  ]),
], ['fee_categories', 'fee_structures', 'fee_structure_items', 'fee_installments']);
