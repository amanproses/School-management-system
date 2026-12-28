import { env, isProduction } from '../../config/env.ts';
import { logger } from '../../config/logger.ts';
import { runAsSchool } from '../../shared/context.ts';
import { hashPassword, passwordSchema } from '../../shared/password.ts';
import { provisionSchoolRoles } from '../../shared/rbac/provision.ts';
import { roleTemplates } from '../../shared/rbac/role-templates.ts';
import { inTransaction } from '../connection.ts';
import { School, User, UserRole } from '../models/index.ts';
import { seedDemoPeople } from './demo-people.ts';
import { seedDemoClassroom } from './demo-classroom.ts';
import { seedDemoExams } from './demo-exams.ts';
import { seedDemoFees } from './demo-fees.ts';
import { seedDemoOperations } from './demo-operations.ts';
import { seedBase } from './base.ts';

const schools = [
  { code: 'GREENFIELD', name: 'Greenfield Demo School', domain: 'greenfield.test', city: 'Pune', state: 'Maharashtra' },
  { code: 'RIVERSIDE', name: 'Riverside Demo School', domain: 'riverside.test', city: 'Kochi', state: 'Kerala' },
];

/** Fictional schools with one account for each role, for development only. Repeatable. */
export async function seedDemo() {
  if (isProduction) throw new Error('Demo data is not available in production');
  if (!env.DEMO_PASSWORD) throw new Error('Set DEMO_PASSWORD in .env first');
  const passwordHash = await hashPassword(passwordSchema.parse(env.DEMO_PASSWORD));
  await seedBase();
  for (const { domain, ...details } of schools) {
    const people = async (schoolId: string) => {
      if (await inTransaction(() => runAsSchool(schoolId, () => seedDemoPeople(domain)))) logger.info(`Added classes, staff and students to ${details.name}`);
      if (await inTransaction(() => runAsSchool(schoolId, seedDemoClassroom))) logger.info(`Added timetable, attendance and homework to ${details.name}`);
      if (await inTransaction(() => runAsSchool(schoolId, seedDemoFees))) logger.info(`Added invoices and payments to ${details.name}`);
      if (await inTransaction(() => runAsSchool(schoolId, seedDemoExams))) logger.info(`Added examinations and results to ${details.name}`);
      if (await inTransaction(() => runAsSchool(schoolId, seedDemoOperations))) logger.info(`Added library, transport and announcements to ${details.name}`);
    };
    const existing = await School.findOne({ where: { code: details.code } });
    if (existing) {
      await people(existing.id);
      continue;
    }
    const created = await inTransaction(async () => {
      const school = await School.create({ ...details, email: `office@${domain}`, phone: '+91 9000000000', board: 'CBSE', onboardingCompletedAt: new Date() });
      const roles = await provisionSchoolRoles(school.id);
      await runAsSchool(school.id, async () => {
        for (const { code, name } of roleTemplates) {
          const user = await User.create({
            email: `${code.replaceAll('_', '.')}@${domain}`, name: `Demo ${name.split(' /')[0]!}`, status: 'active', passwordHash,
            userType: code === 'parent' || code === 'student' ? code : 'staff',
          });
          await UserRole.create({ userId: user.id, roleId: roles.get(code)!.id });
        }
      });
      return school;
    });
    await people(created.id);
    logger.info(`Created ${details.name}. Sign in as school.admin@${domain}`);
  }
}
