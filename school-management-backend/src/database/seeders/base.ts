import { env } from '../../config/env.ts';
import { logger } from '../../config/logger.ts';
import { runAsPlatform } from '../../shared/context.ts';
import { hashPassword, passwordSchema } from '../../shared/password.ts';
import { syncPermissions, syncPlatformRole } from '../../shared/rbac/provision.ts';
import { SubscriptionPlan, User, UserRole } from '../models/index.ts';

const plans = [
  { code: 'starter', name: 'Starter', description: 'For small schools', price: '24000.00', maxStudents: 300, maxStaff: 40, trialDays: 30 },
  { code: 'growth', name: 'Growth', description: 'For growing schools', price: '60000.00', maxStudents: 1500, maxStaff: 150, trialDays: 30 },
  { code: 'enterprise', name: 'Enterprise', description: 'No limits', price: '150000.00', maxStudents: null, maxStaff: null, trialDays: 30 },
];

/** Needed in every environment. Repeatable. */
export async function seedBase() {
  await syncPermissions();
  const role = await syncPlatformRole();
  for (const plan of plans) await SubscriptionPlan.findOrCreate({ where: { code: plan.code }, defaults: plan });

  if (!env.SUPER_ADMIN_EMAIL || !env.SUPER_ADMIN_PASSWORD) return;
  const email = env.SUPER_ADMIN_EMAIL.toLowerCase();
  const password = passwordSchema.parse(env.SUPER_ADMIN_PASSWORD);
  await runAsPlatform(async () => {
    if (await User.findOne({ where: { email } })) return;
    const user = await User.create({
      email, name: 'Super Admin', userType: 'platform', status: 'active', schoolId: null,
      passwordHash: await hashPassword(password), passwordChangedAt: new Date(),
    });
    await UserRole.create({ userId: user.id, roleId: role.id });
    logger.info('Created the first Super Admin');
  });
}
