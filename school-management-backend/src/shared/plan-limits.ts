import { Employee, School, SchoolSubscription, Student, SubscriptionPlan } from '../database/models/index.ts';
import { requireSchoolId } from './context.ts';
import { unprocessable } from './errors.ts';

/** Call inside the transaction that adds the record. The school row is locked so parallel requests cannot pass the limit together. */
export async function assertWithinPlan(kind: 'students' | 'staff') {
  await School.findByPk(requireSchoolId('plan limits'), { lock: true });
  const subscription = await SchoolSubscription.findOne({ where: { status: ['trial', 'active'] }, order: [['createdAt', 'DESC'], ['id', 'DESC']] });
  const plan = subscription && (await SubscriptionPlan.findByPk(subscription.planId));
  const limit = kind === 'students' ? plan?.maxStudents : plan?.maxStaff;
  if (!limit) return;
  const used = kind === 'students' ? await Student.count({ where: { status: 'active' } }) : await Employee.count({ where: { status: ['active', 'on_leave'] } });
  if (used >= limit) throw unprocessable(`The ${plan!.name} plan allows ${limit} ${kind}. Ask the platform administrator to change the plan.`);
}
