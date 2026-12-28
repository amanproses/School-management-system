import { c, defineModel } from '../define.ts';
import { AcademicSession, SchoolClass } from './academic.ts';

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
