import { env } from '../../config/env.ts';
import { inTransaction } from '../../database/connection.ts';
import { OnboardingProgress, School, SchoolRegistration, SchoolSubscription, SubscriptionPlan, User } from '../../database/models/index.ts';
import { audit } from '../../shared/audit.ts';
import type { AuthContext } from '../../shared/auth-context.ts';
import { runAsPlatform, runAsSchool } from '../../shared/context.ts';
import { conflict, forbidden, found, unprocessable } from '../../shared/errors.ts';
import { sendMail } from '../../shared/mail.ts';
import { provisionSchoolRoles } from '../../shared/rbac/provision.ts';
import { SCHOOL_ADMIN } from '../../shared/rbac/role-templates.ts';
import { getSettings } from '../platform/settings.service.ts';
import { createAccount } from '../users/users.service.ts';
import type { RegistrationInput } from './registrations.validator.ts';

const isoDay = (d: Date) => d.toISOString().slice(0, 10);
export const addDays = (day: string, days: number) => isoDay(new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000));

export async function submit(input: RegistrationInput) {
  if (!(await getSettings()).registrationsOpen) throw forbidden('New registrations are closed at the moment', 'REGISTRATIONS_CLOSED');
  if (await SchoolRegistration.findOne({ where: { adminEmail: input.adminEmail, status: 'pending' } })) throw conflict('An application with this administrator email is already waiting for review');
  const row = await SchoolRegistration.create(input);
  await sendMail({
    to: row.adminEmail, subject: 'We received your school registration',
    text: `Hello ${row.adminName},\n\nThank you for registering ${row.schoolName}. We will review your application and email you with the result.`,
  });
  return { status: row.status };
}

export async function getRegistration(id: string) {
  const row = found(await SchoolRegistration.findByPk(id), 'Application');
  // Shown to the reviewer, because approval would fail. The applicant is not told, to avoid revealing who has an account.
  const adminEmailInUse = row.status === 'pending' && Boolean(await runAsPlatform(() => User.findOne({ where: { email: row.adminEmail } })));
  return { ...row.get({ plain: true }), adminEmailInUse };
}
async function pendingRegistration(id: string) {
  const row = found(await SchoolRegistration.findByPk(id, { lock: true }), 'Application');
  if (row.status !== 'pending') throw unprocessable(`This application was already ${row.status}`);
  return row;
}

/** Creates the school, its roles, first administrator and subscription together, or none of them. */
export async function approve(auth: AuthContext, id: string, input: { code: string; planId: string }) {
  const { school, invitation } = await inTransaction(async () => {
    const reg = await pendingRegistration(id);
    const plan = found(await SubscriptionPlan.findOne({ where: { id: input.planId, isActive: true } }), 'Plan');
    if (await School.findOne({ where: { code: input.code } })) throw conflict('Another school already uses this code');
    const created = await School.create({
      name: reg.schoolName, code: input.code, email: reg.schoolEmail, phone: reg.schoolPhone, addressLine: reg.addressLine, city: reg.city, state: reg.state,
      postalCode: reg.postalCode, country: reg.country, board: reg.board,
    });
    const roles = await provisionSchoolRoles(created.id);
    const account = await runAsSchool(created.id, async () => {
      const startsOn = isoDay(new Date());
      const trial = plan.trialDays > 0;
      await SchoolSubscription.create({ planId: plan.id, price: plan.price, startsOn, status: trial ? 'trial' : 'active', endsOn: addDays(startsOn, trial ? plan.trialDays : plan.billingCycle === 'yearly' ? 365 : 30) });
      await OnboardingProgress.create({ completedSteps: [] });
      return createAccount({ name: reg.adminName, email: reg.adminEmail, phone: reg.adminPhone, userType: 'staff', roleIds: [roles.get(SCHOOL_ADMIN)!.id] });
    });
    await reg.update({ status: 'approved', reviewedBy: auth.userId, reviewedAt: new Date(), approvedSchoolId: created.id });
    await audit({ action: 'registration.approve', entityType: 'school_registration', entityId: id, summary: created.name, after: { school: created.name, code: created.code, plan: plan.name } });
    return { school: created, invitation: account.invitation };
  });
  return { schoolId: school.id, invitationSent: await invitation.send() };
}

export async function reject(auth: AuthContext, id: string, reason: string) {
  const reg = await inTransaction(async () => {
    const row = await pendingRegistration(id);
    await row.update({ status: 'rejected', reviewNote: reason, reviewedBy: auth.userId, reviewedAt: new Date() });
    await audit({ action: 'registration.reject', entityType: 'school_registration', entityId: id, summary: row.schoolName, after: { reason } });
    return row;
  });
  return { emailSent: await sendMail({ to: reg.adminEmail, subject: 'About your school registration', text: `Hello ${reg.adminName},\n\nWe could not approve the registration of ${reg.schoolName}.\n\nReason: ${reason}\n\nYou can apply again at ${env.APP_URL}/register.` }) };
}
