import { z } from 'zod';
import { inTransaction } from '../../database/connection.ts';
import { AcademicSession, ClassSubject, Department, Designation, FeeStructure, OnboardingProgress, School, SchoolClass, Section, StoredFile, Subject, User } from '../../database/models/index.ts';
import { audit } from '../../shared/audit.ts';
import { requireSchoolId } from '../../shared/context.ts';
import { badRequest, found, unprocessable } from '../../shared/errors.ts';
import { createRouter } from '../../shared/http/router.ts';
import { validPostalCode } from '../../shared/person.ts';
import { phoneSchema } from '../users/users.validator.ts';

const text = (max: number) => z.string().trim().max(max).nullish().transform((v) => v || null);
const profileSchema = z.object({
  name: z.string().trim().min(3).max(200), email: z.email().max(190), phone: phoneSchema, addressLine: text(255), city: text(100), state: text(100), postalCode: text(20),
  country: z.string().trim().min(2).max(100), board: text(60), website: z.union([z.url({ protocol: /^https?$/ }).max(255), z.literal('').transform(() => null), z.null()]).optional(),
  timezone: z.string().refine((v) => Intl.supportedValuesOf('timeZone').includes(v), 'Unknown time zone'),
  brandColor: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Use a colour such as #172554'), logoFileId: z.uuid().nullable(),
}).partial();

export const schoolRoutes = createRouter('/school');
const r = schoolRoutes;
const update = { access: 'school', permission: 'school.update' } as const;
const mySchool = async (lock = false) => found(await School.findByPk(requireSchoolId(), lock ? { lock: true } : {}), 'School');

r.get('/profile', { access: 'school', permission: ['school.view', 'school.update'] }, () => mySchool());
r.patch('/profile', { ...update, body: profileSchema }, ({ body }) =>
  inTransaction(async () => {
    const school = await mySchool(true);
    if (body.logoFileId) found(await StoredFile.findOne({ where: { id: body.logoFileId, category: 'logo' } }), 'Logo');
    if (body.postalCode && !validPostalCode(body.postalCode, body.country ?? school.country)) throw badRequest('Some details need attention', [{ path: 'postalCode', message: 'Enter a valid PIN or postal code' }]);
    const before = school.get({ plain: true });
    await school.update(body);
    await audit({ action: 'school.update', entityType: 'school', entityId: school.id, before, after: school.get({ plain: true }) });
    return school;
  }));

/** Steps are judged by the data itself, so work done on the normal screens counts too. */
const steps: { step: number; key: string; required: boolean; ready: () => Promise<boolean>; missing: string }[] = [
  { step: 1, key: 'profile', required: true, ready: async () => { const s = await mySchool(); return Boolean(s.addressLine && s.city && s.state); }, missing: 'Enter the school address' },
  { step: 2, key: 'branding', required: false, ready: async () => Boolean((await mySchool()).logoFileId), missing: 'Add a logo' },
  { step: 3, key: 'session', required: true, ready: async () => (await AcademicSession.count({ where: { isCurrent: true } })) > 0, missing: 'Add an academic session and make it current' },
  { step: 4, key: 'classes', required: true, ready: async () => (await SchoolClass.count()) > 0 && (await Section.count()) > 0, missing: 'Add at least one class with a section' },
  { step: 5, key: 'subjects', required: true, ready: async () => (await Subject.count()) > 0 && (await ClassSubject.count()) > 0, missing: 'Add subjects and assign them to a class' },
  { step: 6, key: 'departments', required: false, ready: async () => (await Department.count()) > 0 && (await Designation.count()) > 0, missing: 'Add departments and designations' },
  { step: 7, key: 'staff', required: false, ready: async () => (await User.count({ where: { userType: 'staff' } })) > 1, missing: 'Invite staff' },
  { step: 8, key: 'fees', required: false, ready: async () => (await FeeStructure.count()) > 0, missing: 'Add a fee structure' },
];
const REVIEW_STEP = steps.length + 1;
async function status() {
  const progress = await OnboardingProgress.findOne();
  const ready = await Promise.all(steps.map((s) => s.ready()));
  return {
    currentStep: progress?.currentStep ?? 1, visited: progress?.completedSteps ?? [], completedAt: progress?.completedAt ?? null,
    steps: steps.map(({ step, key, required, missing }, i) => ({ step, key, required, ready: ready[i]!, missing: ready[i] ? null : missing })),
  };
}
r.get('/onboarding', update, () => status());
r.put('/onboarding', { ...update, body: z.object({ currentStep: z.number().int().min(1).max(REVIEW_STEP) }) }, ({ body }) =>
  inTransaction(async () => {
    const [progress] = await OnboardingProgress.findOrCreate({ where: { schoolId: requireSchoolId() }, defaults: { completedSteps: [] } });
    if (progress.completedAt) throw unprocessable('Setup is already finished');
    const visited = new Set([...progress.completedSteps, ...Array.from({ length: body.currentStep - 1 }, (_, i) => i + 1)]);
    await progress.update({ currentStep: body.currentStep, completedSteps: [...visited].sort((a, b) => a - b) });
    return status();
  }));
r.post('/onboarding/finish', update, () =>
  inTransaction(async () => {
    const school = await mySchool(true);
    if (school.onboardingCompletedAt) return status();
    const blocked = (await status()).steps.filter((s) => s.required && !s.ready);
    if (blocked.length) throw unprocessable(`Before finishing: ${blocked.map((s) => s.missing).join('. ')}`);
    const completedAt = new Date();
    const [progress] = await OnboardingProgress.findOrCreate({ where: { schoolId: school.id }, defaults: { completedSteps: [] } });
    await progress.update({ completedAt, currentStep: REVIEW_STEP });
    await school.update({ onboardingCompletedAt: completedAt });
    await audit({ action: 'school.onboarded', entityType: 'school', entityId: school.id });
    return status();
  }));
