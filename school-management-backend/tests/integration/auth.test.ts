import { beforeAll, describe, expect, it } from 'vitest';
import { AuditLog, RefreshToken, School, User } from '../../src/database/models/index.ts';
import { runAsSchool } from '../../src/shared/context.ts';
import { testOutbox } from '../../src/shared/mail.ts';
import { Client, makeSchool, makeUser, PASSWORD, signIn, type TestSchool } from '../helpers/factory.ts';

let school: TestSchool;
beforeAll(async () => { school = await makeSchool(); });
const tokenFor = (email: string) => {
  const mail = testOutbox.filter((m) => m.to === email).at(-1);
  return /token=([\w-]+)/.exec(mail?.text ?? '')?.[1] ?? '';
};
const cookies = (res: { headers: Record<string, unknown> }) => ([res.headers['set-cookie']].flat() as string[]) ?? [];

describe('sign in', () => {
  it('returns the profile, permissions and dashboard', async () => {
    const c = await signIn(school, ['teacher']);
    const me = await c.get('/auth/me');
    expect(me.body.data).toMatchObject({ dashboard: 'teacher', school: { id: school.id }, roles: [{ code: 'teacher' }] });
    expect(me.body.data.permissions).toContain('attendance.mark');
    expect(me.body.data.permissions).not.toContain('user.manage');
    expect(JSON.stringify(me.body)).not.toMatch(/passwordHash|argon2/);
  });
  it('sets HttpOnly cookies and sends no token in the body', async () => {
    const user = await makeUser(school, ['teacher']);
    const res = await new Client().login(user.email);
    const set = cookies(res);
    expect(set.find((c) => c.startsWith('sms_access='))).toMatch(/HttpOnly.*SameSite=Lax/);
    expect(set.find((c) => c.startsWith('sms_refresh='))).toMatch(/Path=\/api\/v1\/auth.*HttpOnly/);
    expect(res.body).toEqual({ success: true, data: null });
  });
  it('gives the same answer for a wrong password, unknown email and inactive user', async () => {
    const inactive = await makeUser(school, ['teacher']);
    await runAsSchool(school.id, () => inactive.update({ status: 'inactive' }));
    const active = await makeUser(school, ['teacher']);
    const bodies = [await new Client().login(active.email, 'wrong'), await new Client().login('nobody@example.test'), await new Client().login(inactive.email)];
    for (const r of bodies) expect([r.status, r.body.error.code, r.body.error.message]).toEqual([401, 'INVALID_CREDENTIALS', 'Email or password is incorrect']);
  });
  it('locks an account after five failures, even with the right password', async () => {
    const user = await makeUser(school, ['teacher']);
    for (let i = 0; i < 5; i++) expect((await new Client().login(user.email, 'wrong')).status).toBe(401);
    expect((await new Client().login(user.email)).status).toBe(429);
  });
  it('blocks a suspended school at sign in and during a session', async () => {
    const other = await makeSchool();
    const c = await signIn(other, ['school_admin']);
    expect((await c.get('/users')).status).toBe(200);
    await School.update({ status: 'suspended' }, { where: { id: other.id } });
    expect((await c.get('/users')).body.error.code).toBe('SCHOOL_SUSPENDED');
    expect((await new Client().login(c.user.email)).body.error.code).toBe('SCHOOL_SUSPENDED');
  });
});

describe('session', () => {
  it('rejects requests without a session', async () => {
    expect((await new Client().get('/auth/me')).status).toBe(401);
    expect((await new Client().get('/users')).status).toBe(401);
  });
  it('requires the CSRF token and a trusted origin for changes', async () => {
    const c = await signIn(school, ['school_admin']);
    expect((await c.raw('post', '/users').send({})).body.error.code).toBe('CSRF');
    expect((await c.post('/users', {}).set('Origin', 'https://evil.example')).body.error.code).toBe('BAD_ORIGIN');
    expect((await new Client().post('/auth/login', { email: 'a@b.co', password: 'x' }).set('Origin', 'https://evil.example')).status).toBe(403);
  });
  it('rotates refresh tokens and revokes the family when an old one is replayed', async () => {
    const user = await makeUser(school, ['teacher']);
    const c = new Client();
    const first = cookies(await c.login(user.email)).find((x) => x.startsWith('sms_refresh='))!.split(';')[0]!;
    expect((await c.post('/auth/refresh')).status).toBe(200);
    // Inside the grace window a second tab may still use the old token.
    expect((await new Client().raw('post', '/auth/refresh').set('Cookie', first)).status).toBe(200);
    await RefreshToken.update({ rotatedAt: new Date(Date.now() - 60_000) }, { where: { userId: user.id } });
    expect((await new Client().raw('post', '/auth/refresh').set('Cookie', first)).body.error.code).toBe('SESSION_ENDED');
    expect((await c.get('/auth/me')).status).toBe(401);
  });
  it('ends access at logout, not when the token expires', async () => {
    const user = await makeUser(school, ['teacher']);
    const c = new Client();
    const access = cookies(await c.login(user.email)).find((x) => x.startsWith('sms_access='))!.split(';')[0]!;
    await c.post('/auth/logout');
    expect((await new Client().raw('get', '/auth/me').set('Cookie', access)).status).toBe(401);
  });
  it('lists sessions and revokes only own ones', async () => {
    const c = await signIn(school, ['teacher']);
    const second = new Client();
    await second.login(c.user.email);
    const list = (await c.get('/auth/sessions')).body.data as { id: string; current: boolean }[];
    expect(list).toHaveLength(2);
    const other = list.find((s) => !s.current)!;
    const stranger = await signIn(school, ['teacher']);
    expect((await stranger.delete(`/auth/sessions/${other.id}`)).status).toBe(404);
    expect((await c.delete(`/auth/sessions/${other.id}`)).status).toBe(200);
    expect((await second.get('/auth/me')).status).toBe(401);
  });
});

describe('passwords', () => {
  it('activates an invited user once', async () => {
    const admin = await signIn(school, ['school_admin']);
    const email = `new${Date.now()}@example.test`;
    expect((await admin.post('/users', { name: 'New Teacher', email, roleIds: [school.roles.get('teacher')!.id] })).status).toBe(201);
    const token = tokenFor(email);
    expect((await new Client().login(email)).status).toBe(401);
    expect((await new Client().get(`/auth/activation?token=${token}`)).body.data).toEqual({ name: 'New Teacher', email });
    expect((await new Client().post('/auth/activate', { token, password: 'short' })).status).toBe(400);
    expect((await new Client().post('/auth/activate', { token, password: PASSWORD })).status).toBe(200);
    expect((await new Client().post('/auth/activate', { token, password: PASSWORD })).status).toBe(400);
    expect((await new Client().login(email)).status).toBe(200);
  });
  it('resets a forgotten password and ends existing sessions', async () => {
    const c = await signIn(school, ['teacher']);
    expect((await new Client().post('/auth/forgot-password', { email: 'nobody@example.test' })).status).toBe(200);
    await new Client().post('/auth/forgot-password', { email: c.user.email });
    const token = tokenFor(c.user.email);
    expect((await new Client().post('/auth/activate', { token, password: 'Another-pass-1' })).status).toBe(400);
    expect((await new Client().post('/auth/reset-password', { token, password: 'Another-pass-1' })).status).toBe(200);
    expect((await c.get('/auth/me')).status).toBe(401);
    expect((await new Client().login(c.user.email, 'Another-pass-1')).status).toBe(200);
  });
  it('changes a password only with the current one', async () => {
    const c = await signIn(school, ['teacher']);
    expect((await c.post('/auth/change-password', { currentPassword: 'nope', newPassword: 'Another-pass-1' })).status).toBe(400);
    expect((await c.post('/auth/change-password', { currentPassword: PASSWORD, newPassword: 'Another-pass-1' })).status).toBe(200);
    expect((await c.get('/auth/me')).status).toBe(200);
    const log = await runAsSchool(school.id, () => AuditLog.findOne({ where: { action: 'auth.password_change', entityId: c.user.id } }));
    expect(log).not.toBeNull();
    expect(await runAsSchool(school.id, () => User.count({ where: { id: c.user.id } }))).toBe(1);
  });
});
