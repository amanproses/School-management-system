import { beforeAll, describe, expect, it } from 'vitest';
import { AuditLog, Role, School, SchoolRegistration, SchoolSubscription, SubscriptionPlan, User } from '../../src/database/models/index.ts';
import { env } from '../../src/config/env.ts';
import { runAsPlatform } from '../../src/shared/context.ts';
import { testOutbox } from '../../src/shared/mail.ts';
import { roleTemplates } from '../../src/shared/rbac/role-templates.ts';
import { Client, makeSchool, PASSWORD, signIn, unique } from '../helpers/factory.ts';

type Session = Awaited<ReturnType<typeof signIn>>;
let platform: Session;
let planId: string;
const application = () => {
  const tag = unique('r').toLowerCase();
  return { schoolName: `School ${tag}`, schoolEmail: `office@${tag}.test`, schoolPhone: '+91 9000000001', city: 'Pune', adminName: 'First Admin', adminEmail: `admin@${tag}.test`, adminPhone: '+91 9000000002' };
};
const apply = async (body = application()) => {
  expect((await new Client().post('/registrations', body)).status).toBe(201);
  const row = await SchoolRegistration.findOne({ where: { adminEmail: body.adminEmail }, order: [['createdAt', 'DESC']] });
  return { ...body, id: row!.id };
};
beforeAll(async () => {
  platform = await signIn(null, [], 'platform');
  planId = (await SubscriptionPlan.findOne({ where: { code: 'starter' } }))!.id;
});

it('takes a new school from application to finished setup', async () => {
  const reg = await apply();
  expect((await platform.get('/platform/registrations?search=' + encodeURIComponent(reg.schoolName))).body.data[0]).toMatchObject({ status: 'pending' });
  const code = unique('NEW');
  const approved = await platform.post(`/platform/registrations/${reg.id}/approve`, { code, planId });
  expect(approved.body.data).toMatchObject({ invitationSent: true });
  const token = /token=([\w-]+)/.exec(testOutbox.filter((m) => m.to === reg.adminEmail).at(-1)!.text)![1];
  expect((await new Client().post('/auth/activate', { token, password: PASSWORD })).status).toBe(200);

  const admin = new Client();
  await admin.login(reg.adminEmail);
  expect((await admin.get('/auth/me')).body.data).toMatchObject({ dashboard: 'school', school: { code: code.toUpperCase(), onboarded: false } });
  expect((await admin.post('/school/onboarding/finish')).body.error.message).toMatch(/address.*session.*class.*subjects/s);
  // Progress is kept, so setup can continue later.
  await admin.put('/school/onboarding', { currentStep: 4 });
  expect((await admin.get('/school/onboarding')).body.data).toMatchObject({ currentStep: 4, visited: [1, 2, 3] });

  expect((await admin.patch('/school/profile', { addressLine: '1 Demo Road', city: 'Pune', state: 'Maharashtra' })).status).toBe(200);
  const session = await admin.post('/academics/sessions', { name: '2026-27', startsOn: '2026-04-01', endsOn: '2027-03-31' });
  await admin.put(`/academics/sessions/${session.body.data.id}/current`);
  const cls = await admin.post('/academics/classes', { name: 'Class 1', code: 'c1' });
  await admin.post('/academics/sections', { classId: cls.body.data.id, name: 'A' });
  const subject = await admin.post('/academics/subjects', { name: 'English', code: 'eng' });
  await admin.put(`/academics/classes/${cls.body.data.id}/subjects`, { subjects: [{ subjectId: subject.body.data.id }] });
  const done = await admin.post('/school/onboarding/finish');
  expect(done.status).toBe(200);
  expect((await admin.get('/auth/me')).body.data.school.onboarded).toBe(true);

  const school = await School.findOne({ where: { code: code.toUpperCase() } });
  await runAsPlatform(async () => {
    expect(await Role.count({ where: { schoolId: school!.id } })).toBe(roleTemplates.length);
    expect(await SchoolSubscription.findOne({ where: { schoolId: school!.id } })).toMatchObject({ status: 'trial', price: '24000.00' });
  });
});

describe('test passwords', () => {
  const approve = async () => {
    const reg = await apply();
    const approved = await platform.post(`/platform/registrations/${reg.id}/approve`, { code: unique('TST'), planId });
    return { ...reg, path: `/platform/schools/${approved.body.data.schoolId}/test-password` };
  };
  it('lets a new school sign in without the email', async () => {
    const reg = await approve();
    const { body } = await platform.post(reg.path);
    expect(body.data).toMatchObject({ email: reg.adminEmail });
    const login = (password: string) => new Client().post('/auth/login', { email: reg.adminEmail, password });
    expect((await login(body.data.password)).status).toBe(200);
    // A second one replaces the first, and the emailed link no longer works.
    const again = (await platform.post(reg.path)).body.data.password;
    expect((await login(body.data.password)).status).toBe(401);
    expect((await login(again)).status).toBe(200);
    const token = /token=([\w-]+)/.exec(testOutbox.filter((m) => m.to === reg.adminEmail).at(-1)!.text)![1];
    expect((await new Client().post('/auth/activate', { token, password: PASSWORD })).status).toBe(400);
  });
  it('is refused to school users and when turned off', async () => {
    const reg = await approve();
    const staff = await signIn(await makeSchool(), ['school_admin']);
    expect((await staff.post(reg.path)).status).toBe(403);
    env.TEST_PASSWORDS_ENABLED = false;
    try { expect((await platform.post(reg.path)).body.error.code).toBe('TEST_PASSWORDS_OFF'); } finally { env.TEST_PASSWORDS_ENABLED = true; }
  });
});

describe('review', () => {
  it('approves once, even when two reviewers act together', async () => {
    const reg = await apply();
    const results = await Promise.all([1, 2].map(() => platform.post(`/platform/registrations/${reg.id}/approve`, { code: unique('DUP'), planId })));
    expect(results.map((r) => r.status).sort()).toEqual([200, 422]);
    expect(await runAsPlatform(() => User.count({ where: { email: reg.adminEmail } }))).toBe(1);
  });
  it('leaves nothing behind when approval fails', async () => {
    const { school } = await makeSchool();
    const taken = await signIn(await makeSchool(), ['teacher']);
    const reg = await apply({ ...application(), adminEmail: taken.user.email });
    expect((await platform.get(`/platform/registrations/${reg.id}`)).body.data.adminEmailInUse).toBe(true);
    const code = unique('GHOST');
    expect((await platform.post(`/platform/registrations/${reg.id}/approve`, { code, planId })).status).toBe(409);
    expect(await School.count({ where: { code: code.toUpperCase() } })).toBe(0);
    expect((await platform.post(`/platform/registrations/${reg.id}/approve`, { code: school.code, planId })).status).toBe(409);
  });
  it('rejects with a reason that reaches the applicant, who can apply again', async () => {
    const reg = await apply();
    expect((await new Client().post('/registrations', application())).status).toBe(201);
    expect((await platform.post(`/platform/registrations/${reg.id}/reject`, {})).status).toBe(400);
    expect((await platform.post(`/platform/registrations/${reg.id}/reject`, { reason: 'Documents are missing' })).status).toBe(200);
    expect(testOutbox.filter((m) => m.to === reg.adminEmail).at(-1)!.text).toContain('Documents are missing');
    expect((await platform.post(`/platform/registrations/${reg.id}/approve`, { code: unique('R'), planId })).status).toBe(422);
    const { id: _id, ...again } = reg;
    expect((await new Client().post('/registrations', again)).status).toBe(201);
    expect((await new Client().post('/registrations', again)).status).toBe(409);
  });
  it('honours closed registrations', async () => {
    const settings = { registrationsOpen: false, supportEmail: 'help@example.test', supportPhone: '' };
    await platform.put('/platform/settings', settings);
    try {
      expect((await new Client().post('/registrations', application())).body.error.code).toBe('REGISTRATIONS_CLOSED');
      expect((await new Client().get('/registrations/info')).body.data).toEqual(settings);
    } finally {
      await platform.put('/platform/settings', { ...settings, registrationsOpen: true });
    }
  });
});

describe('platform administration', () => {
  it('suspends a school with a reason and records it', async () => {
    const s = await makeSchool();
    const admin = await signIn(s, ['school_admin']);
    expect((await platform.put(`/platform/schools/${s.id}/status`, { status: 'suspended' })).status).toBe(400);
    expect((await platform.put(`/platform/schools/${s.id}/status`, { status: 'suspended', reason: 'Unpaid invoice' })).status).toBe(200);
    expect((await admin.get('/users')).status).toBe(403);
    expect(await runAsPlatform(() => AuditLog.findOne({ where: { action: 'school.status', entityId: s.id } }))).toMatchObject({ schoolId: null, after: { status: 'suspended' } });
  });
  it('keeps the old record when the plan changes', async () => {
    const s = await makeSchool();
    const growth = (await SubscriptionPlan.findOne({ where: { code: 'growth' } }))!.id;
    const body = { status: 'active', startsOn: '2026-04-01', endsOn: '2027-03-31' };
    for (const id of [planId, planId, growth]) expect((await platform.put(`/platform/schools/${s.id}/subscription`, { ...body, planId: id })).status).toBe(200);
    const rows = await runAsPlatform(() => SchoolSubscription.findAll({ where: { schoolId: s.id }, order: [['createdAt', 'ASC'], ['id', 'ASC']] }));
    expect(rows.map((x) => x.status)).toEqual(['cancelled', 'active']);
  });
  it('cannot reach school users through the platform user endpoints', async () => {
    const teacher = await signIn(await makeSchool(), ['teacher']);
    expect((await platform.get(`/platform/users?search=${teacher.user.email}`)).body.meta.total).toBe(0);
    expect((await platform.get(`/platform/users/${teacher.user.id}`)).status).toBe(404);
    expect((await platform.patch(`/platform/users/${teacher.user.id}`, { name: 'Changed' })).status).toBe(404);
    expect((await platform.put(`/platform/users/${teacher.user.id}/status`, { status: 'inactive' })).status).toBe(404);
    expect((await platform.post('/platform/users', { name: 'Second Admin', email: `${unique('p')}@example.test` })).status).toBe(201);
  });
  it('summarises the platform', async () => {
    const data = (await platform.get('/platform/dashboard')).body.data;
    expect(data.activeSchools).toBeGreaterThan(0);
    expect(data.schoolsByMonth.length).toBeGreaterThan(0);
  });
});
