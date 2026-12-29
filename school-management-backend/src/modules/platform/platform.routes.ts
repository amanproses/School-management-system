import { QueryTypes } from 'sequelize';
import { z } from 'zod';
import { env } from '../../config/env.ts';
import { inTransaction, sequelize } from '../../database/connection.ts';
import { Role, School, SchoolRegistration, SchoolSubscription, SubscriptionPlan, User } from '../../database/models/index.ts';
import { audit } from '../../shared/audit.ts';
import { conflict, found, unprocessable } from '../../shared/errors.ts';
import { gridRoutes } from '../../shared/grid/export.ts';
import type { GridDefinition } from '../../shared/grid/grid.ts';
import { createRouter, idParams } from '../../shared/http/router.ts';
import type { Permission } from '../../shared/rbac/catalogue.ts';
import { auditGrid } from '../audit/audit.routes.ts';
import { createTestPassword } from '../auth/auth.service.ts';
import * as registrations from '../registrations/registrations.service.ts';
import { approveSchema, rejectSchema } from '../registrations/registrations.validator.ts';
import { usersGrid } from '../users/users.grid.ts';
import * as users from '../users/users.service.ts';
import { createUserSchema, updateUserSchema, userStatusSchema } from '../users/users.validator.ts';
import { getSettings, saveSettings, settingsSchema } from './settings.service.ts';
import { dateSchema } from '../../shared/person.ts';

export const platformRoutes = createRouter('/platform');
const r = platformRoutes;
const allow = <const P extends Permission>(permission: P) => ({ access: 'platform', permission }) as const;

r.get('/dashboard', allow('platform.dashboard.view'), async () => {
  const [counts] = await sequelize.query<Record<string, number | string>>(
    `SELECT (SELECT COUNT(*) FROM schools WHERE status = 'active') AS activeSchools, (SELECT COUNT(*) FROM schools WHERE status = 'suspended') AS suspendedSchools,
            (SELECT COUNT(*) FROM school_registrations WHERE status = 'pending') AS pendingApplications, (SELECT COUNT(*) FROM users WHERE status = 'active' AND school_id IS NOT NULL) AS activeUsers,
            (SELECT COUNT(*) FROM school_subscriptions WHERE status IN ('trial','active') AND ends_on BETWEEN CURDATE() AND CURDATE() + INTERVAL 30 DAY) AS endingSoon`, { type: QueryTypes.SELECT });
  const [recent, byMonth] = await Promise.all([
    SchoolRegistration.findAll({ where: { status: 'pending' }, order: [['createdAt', 'ASC']], limit: 5, attributes: ['id', 'schoolName', 'city', 'createdAt'] }),
    sequelize.query<{ month: string; schools: number }>("SELECT DATE_FORMAT(created_at, '%Y-%m') AS month, COUNT(*) AS schools FROM schools WHERE created_at >= CURDATE() - INTERVAL 12 MONTH GROUP BY month ORDER BY month", { type: QueryTypes.SELECT }),
  ]);
  return { ...counts, pending: recent, schoolsByMonth: byMonth };
});

gridRoutes(r, '/registrations', {
  name: 'registrations', title: 'School applications', model: SchoolRegistration, defaultSort: 'createdAt:desc',
  fields: {
    schoolName: { label: 'School', type: 'text', searchable: true }, city: { label: 'City', type: 'text', searchable: true }, state: { label: 'State', type: 'text' }, board: { label: 'Board', type: 'text' },
    expectedStudents: { label: 'Students', type: 'number' }, adminName: { label: 'Administrator', type: 'text', searchable: true }, adminEmail: { label: 'Administrator email', type: 'text', searchable: true },
    status: { label: 'Status', type: 'enum' }, createdAt: { label: 'Received', type: 'datetime' }, reviewedAt: { label: 'Reviewed', type: 'datetime' },
  },
}, allow('platform.registrations.view'));
r.get('/registrations/:id', { ...allow('platform.registrations.view'), params: idParams }, ({ params }) => registrations.getRegistration(params.id));
r.post('/registrations/:id/approve', { ...allow('platform.registrations.review'), params: idParams, body: approveSchema }, ({ auth, params, body }) => registrations.approve(auth, params.id, body));
r.post('/registrations/:id/reject', { ...allow('platform.registrations.review'), params: idParams, body: rejectSchema }, ({ auth, params, body }) => registrations.reject(auth, params.id, body.reason));

const latestSubscription = async (schoolIds: string[]) => {
  const rows = await SchoolSubscription.findAll({ where: { schoolId: schoolIds }, include: [{ association: 'plan' }], order: [['createdAt', 'ASC'], ['id', 'ASC']] });
  return new Map(rows.map((s) => [s.schoolId, s]));
};
gridRoutes(r, '/schools', {
  name: 'schools', title: 'Schools', model: School, defaultSort: 'name:asc',
  fields: {
    name: { label: 'School', type: 'text', searchable: true }, code: { label: 'Code', type: 'text', searchable: true }, city: { label: 'City', type: 'text', searchable: true }, state: { label: 'State', type: 'text' },
    email: { label: 'Email', type: 'text', searchable: true }, status: { label: 'Status', type: 'enum' }, onboardingCompletedAt: { label: 'Setup finished', type: 'datetime' }, createdAt: { label: 'Joined', type: 'datetime' },
  },
  enrich: async (rows) => {
    const ids = rows.map((row) => row.id as string);
    const subscriptions = await latestSubscription(ids);
    for (const row of rows) {
      const s = subscriptions.get(row.id as string);
      Object.assign(row, { plan: (s?.get('plan') as { name?: string } | undefined)?.name ?? null, subscriptionStatus: s?.status ?? null, subscriptionEndsOn: s?.endsOn ?? null });
    }
  },
} satisfies GridDefinition, allow('platform.schools.view'));
r.get('/schools/:id', { ...allow('platform.schools.view'), params: idParams }, async ({ params }) => {
  const school = found(await School.findByPk(params.id), 'School');
  const [staff, subscription] = [await User.count({ where: { schoolId: school.id, userType: 'staff' } }), (await latestSubscription([school.id])).get(school.id) ?? null];
  return { ...school.get({ plain: true }), staff, subscription, testPasswords: env.TEST_PASSWORDS_ENABLED };
});
r.post('/schools/:id/test-password', { ...allow('platform.schools.manage'), params: idParams }, ({ params }) => createTestPassword(params.id));
r.put('/schools/:id/status', { ...allow('platform.schools.manage'), params: idParams, body: z.object({ status: z.enum(['active', 'suspended']), reason: z.string().trim().max(500).optional() }).refine((v) => v.status === 'active' || (v.reason?.length ?? 0) >= 5, { path: ['reason'], message: 'Give a reason for suspending the school' }) }, ({ params, body }) =>
  inTransaction(async () => {
    const school = found(await School.findByPk(params.id, { lock: true }), 'School');
    const before = school.status;
    await school.update({ status: body.status });
    await audit({ action: 'school.status', entityType: 'school', entityId: school.id, summary: [school.name, body.reason].filter(Boolean).join(': '), before: { status: before }, after: { status: body.status } });
    return { status: school.status };
  }));
const subscriptionSchema = z.object({ planId: z.uuid(), status: z.enum(['trial', 'active', 'expired', 'cancelled']), startsOn: dateSchema(), endsOn: dateSchema() }).refine((v) => v.endsOn >= v.startsOn, { path: ['endsOn'], message: 'The end date must not be before the start date' });
r.put('/schools/:id/subscription', { ...allow('platform.plans.manage'), params: idParams, body: subscriptionSchema }, ({ params, body }) =>
  inTransaction(async () => {
    const school = found(await School.findByPk(params.id, { lock: true }), 'School');
    const plan = found(await SubscriptionPlan.findByPk(body.planId), 'Plan');
    const current = (await latestSubscription([school.id])).get(school.id);
    const live = current && (current.status === 'trial' || current.status === 'active');
    // A change of plan starts a new record, so the history of what was agreed is kept.
    const amend = current && current.planId === plan.id && live;
    if (live && !amend) await current.update({ status: 'cancelled' });
    const row = amend ? await current.update(body) : await SchoolSubscription.create({ ...body, price: plan.price, schoolId: school.id });
    await audit({ action: 'school.subscription', entityType: 'school', entityId: school.id, summary: `${school.name}: ${plan.name}`, after: { ...body, plan: plan.name } });
    return row;
  }));

const planSchema = z.object({
  name: z.string().trim().min(2).max(100), code: z.string().trim().min(2).max(40).regex(/^[a-z0-9-]+$/, 'Use lowercase letters, numbers and hyphens'), description: z.string().trim().max(500).nullish(),
  price: z.string().regex(/^\d{1,10}(\.\d{1,2})?$/, 'Enter an amount such as 24000.00'), billingCycle: z.enum(['monthly', 'yearly']), maxStudents: z.number().int().min(1).nullish(), maxStaff: z.number().int().min(1).nullish(),
  trialDays: z.number().int().min(0).max(365), isActive: z.boolean(),
});
gridRoutes(r, '/plans', {
  name: 'plans', title: 'Subscription plans', model: SubscriptionPlan, defaultSort: 'price:asc',
  fields: {
    name: { label: 'Plan', type: 'text', searchable: true }, code: { label: 'Code', type: 'text', searchable: true }, description: { label: 'Description', type: 'text' }, price: { label: 'Price', type: 'money' }, billingCycle: { label: 'Billing', type: 'enum' },
    maxStudents: { label: 'Student limit', type: 'number' }, maxStaff: { label: 'Staff limit', type: 'number' }, trialDays: { label: 'Trial days', type: 'number' }, isActive: { label: 'Active', type: 'boolean' },
  },
}, allow('platform.plans.view'));
r.get('/plans/:id', { ...allow('platform.plans.view'), params: idParams }, async ({ params }) => found(await SubscriptionPlan.findByPk(params.id), 'Plan'));
r.post('/plans', { ...allow('platform.plans.manage'), body: planSchema, status: 201 }, ({ body }) => inTransaction(async () => {
  if (await SubscriptionPlan.findOne({ where: { code: body.code } })) throw conflict('Another plan already uses this code');
  const plan = await SubscriptionPlan.create(body);
  await audit({ action: 'plan.create', entityType: 'plan', entityId: plan.id, after: body });
  return plan;
}));
r.patch('/plans/:id', { ...allow('platform.plans.manage'), params: idParams, body: planSchema.partial() }, ({ params, body }) => inTransaction(async () => {
  const plan = found(await SubscriptionPlan.findByPk(params.id, { lock: true }), 'Plan');
  const before = plan.get({ plain: true });
  if (body.code && body.code !== plan.code) throw unprocessable('The plan code cannot be changed');
  await plan.update(body);
  await audit({ action: 'plan.update', entityType: 'plan', entityId: plan.id, before, after: plan.get({ plain: true }) });
  return plan;
}));

gridRoutes(r, '/users', { ...usersGrid, name: 'platform-users', title: 'Platform users' }, { ...allow('platform.users.view'), scope: () => ({ schoolId: null }) });
r.post('/users', { ...allow('platform.users.manage'), body: createUserSchema.omit({ roleIds: true }), status: 201 }, async ({ auth, body }) => {
  const role = found(await Role.findOne({ where: { code: 'super_admin', schoolId: null } }), 'Role');
  return users.createUser(auth, { ...body, roleIds: [role.id] });
});
r.get('/users/:id', { ...allow('platform.users.view'), params: idParams }, async ({ params }) => {
  found(await User.findOne({ where: { id: params.id, schoolId: null } }), 'User');
  return users.getUser(params.id);
});
r.patch('/users/:id', { ...allow('platform.users.manage'), params: idParams, body: updateUserSchema }, ({ auth, params, body }) => users.updateUser(auth, params.id, body));
r.put('/users/:id/status', { ...allow('platform.users.manage'), params: idParams, body: userStatusSchema }, ({ auth, params, body }) => users.setStatus(auth, params.id, body.status));
r.post('/users/:id/invitation', { ...allow('platform.users.manage'), params: idParams }, ({ auth, params }) => users.resendInvitation(auth, params.id));

gridRoutes(r, '/audit-logs', { ...auditGrid, title: 'Platform audit log' }, { ...allow('platform.audit.view'), scope: () => ({ schoolId: null }) });
r.get('/settings', allow('platform.settings.manage'), () => getSettings());
r.put('/settings', { ...allow('platform.settings.manage'), body: settingsSchema }, ({ body }) => saveSettings(body));
