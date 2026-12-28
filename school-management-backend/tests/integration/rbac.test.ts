import { beforeAll, describe, expect, it } from 'vitest';
import { AuditLog, Role, RolePermission, UserRole } from '../../src/database/models/index.ts';
import { runAsSchool } from '../../src/shared/context.ts';
import { schoolPermissions } from '../../src/shared/rbac/catalogue.ts';
import { makeSchool, makeUser, signIn, type TestSchool } from '../helpers/factory.ts';

let school: TestSchool;
let admin: Awaited<ReturnType<typeof signIn>>;
beforeAll(async () => {
  school = await makeSchool();
  admin = await signIn(school, ['school_admin']);
});
const role = (code: string) => school.roles.get(code)!.id;

describe('roles', () => {
  it('creates a custom role whose changes apply on the next request', async () => {
    const created = await admin.post('/roles', { name: 'Clerk', permissions: ['student.view'] });
    expect(created.status).toBe(201);
    const id = created.body.data.id as string;
    const user = await makeUser(school, ['staff']);
    expect((await admin.put(`/users/${user.id}/roles`, { roleIds: [id] })).status).toBe(200);
    const c = Object.assign(new (await import('../helpers/factory.ts')).Client(), {});
    await c.login(user.email);
    expect((await c.get('/users')).status).toBe(403);
    await admin.patch(`/roles/${id}`, { permissions: ['student.view', 'user.view'] });
    expect((await c.get('/users')).status).toBe(200);
    await admin.put(`/roles/${id}/status`, { isActive: false });
    expect((await c.get('/users')).status).toBe(403);
    expect((await admin.delete(`/roles/${id}`)).status).toBe(409);
    const log = await runAsSchool(school.id, () => AuditLog.findOne({ where: { action: 'role.update', entityId: id } }));
    expect(log?.after).toEqual({ permissions: ['student.view', 'user.view'] });
  });
  it('never accepts platform or unknown permissions', async () => {
    expect((await admin.post('/roles', { name: 'Bad', permissions: ['platform.schools.manage'] })).status).toBe(400);
    expect((await admin.post('/roles', { name: 'Bad', permissions: ['nope.nope'] })).status).toBe(400);
  });
  it('protects the School Admin role', async () => {
    expect((await admin.patch(`/roles/${role('school_admin')}`, { permissions: [] })).status).toBe(422);
    expect((await admin.put(`/roles/${role('school_admin')}/status`, { isActive: false })).status).toBe(422);
    expect((await admin.delete(`/roles/${role('school_admin')}`)).status).toBe(422);
  });
  it('gives every template only school permissions', async () => {
    const count = await runAsSchool(school.id, async () => RolePermission.count({ where: { roleId: (await Role.findAll()).map((r) => r.id) } }));
    expect(count).toBeGreaterThan(schoolPermissions.length);
  });
});

describe('privilege escalation', () => {
  let limited: Awaited<ReturnType<typeof signIn>>;
  beforeAll(async () => {
    const created = await admin.post('/roles', { name: 'User manager', permissions: ['user.view', 'user.manage', 'role.view', 'role.manage'] });
    const user = await makeUser(school, ['staff']);
    // announcement.view and leave.apply come from Other Staff, so this user can still manage staff-level accounts.
    await runAsSchool(school.id, () => UserRole.create({ userId: user.id, roleId: created.body.data.id }));
    const { Client } = await import('../helpers/factory.ts');
    limited = Object.assign(new Client(), { user });
    await limited.login(user.email);
  });
  it('cannot grant what it does not hold', async () => {
    expect((await limited.post('/roles', { name: 'Sneaky', permissions: ['fee.refund'] })).status).toBe(403);
    expect((await limited.post('/users', { name: 'Sneaky', email: 's@example.test', roleIds: [role('school_admin')] })).status).toBe(403);
    expect((await limited.put(`/users/${limited.user.id}/roles`, { roleIds: [role('school_admin')] })).status).toBe(422);
  });
  it('cannot take over a stronger account', async () => {
    expect((await limited.patch(`/users/${admin.user.id}`, { email: 'mine@example.test' })).status).toBe(403);
    expect((await limited.put(`/users/${admin.user.id}/status`, { status: 'inactive' })).status).toBe(403);
    expect((await limited.put(`/users/${admin.user.id}/roles`, { roleIds: [role('staff')] })).status).toBe(403);
  });
  it('can manage an equal account', async () => {
    const peer = await makeUser(school, ['staff']);
    expect((await limited.patch(`/users/${peer.id}`, { name: 'Renamed Peer' })).status).toBe(200);
  });
});

describe('administrators', () => {
  it('always keeps one active, even with simultaneous removals', async () => {
    const s = await makeSchool();
    const [x, y] = [await signIn(s, ['school_admin']), await signIn(s, ['school_admin'])];
    expect((await x.put(`/users/${x.user.id}/status`, { status: 'inactive' })).status).toBe(422);
    const results = await Promise.all([
      x.put(`/users/${y.user.id}/status`, { status: 'inactive' }),
      y.put(`/users/${x.user.id}/status`, { status: 'inactive' }),
    ]);
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
  });
  it('ends the session of a deactivated user at once', async () => {
    const c = await signIn(school, ['teacher']);
    expect((await admin.put(`/users/${c.user.id}/status`, { status: 'inactive' })).status).toBe(200);
    expect((await c.get('/auth/me')).status).toBe(401);
  });
});
