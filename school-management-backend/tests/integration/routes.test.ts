import { beforeAll, describe, expect, it } from 'vitest';
import { StoredFile, User } from '../../src/database/models/index.ts';
import { runAsSchool } from '../../src/shared/context.ts';
import { routeRegistry, type RouteInfo } from '../../src/shared/http/router.ts';
import { roleTemplates } from '../../src/shared/rbac/role-templates.ts';
import { makeSchool, makeUser, signIn, type TestSchool } from '../helpers/factory.ts';

type Session = Awaited<ReturnType<typeof signIn>>;
let a: TestSchool;
let b: TestSchool;
let adminB: Session;
/** One record of school A for each route prefix that takes an id. A new module must add itself here. */
const idsOfA: Record<string, string> = {};
/** Valid bodies, so a request reaches the ownership check instead of stopping at validation. */
const bodies: Record<string, () => object> = {
  'patch /users/:id': () => ({ name: 'Taken Over' }),
  'put /users/:id/roles': () => ({ roleIds: [b.roles.get('staff')!.id] }),
  'put /users/:id/status': () => ({ status: 'inactive' }),
  'patch /roles/:id': () => ({ name: 'Taken Over' }),
  'put /roles/:id/status': () => ({ isActive: false }),
};
const key = (r: RouteInfo) => `${r.method} ${r.path}`;
const prefixOf = (path: string) => path.split('/:')[0]!;
const schoolRoutes = () => routeRegistry.filter((r) => r.access === 'school' || r.access === 'school-member');

beforeAll(async () => {
  [a, b] = [await makeSchool('A'), await makeSchool('B')];
  adminB = await signIn(b, ['school_admin']);
  const user = await makeUser(a, ['teacher']);
  idsOfA['/users'] = user.id;
  idsOfA['/roles'] = a.roles.get('teacher')!.id;
  idsOfA['/files'] = await runAsSchool(a.id, async () => (await StoredFile.create({ storageKey: `${a.id}/logo/x.png`, originalName: 'x.png', mimeType: 'image/png', size: 1, category: 'logo' })).id);
});

describe('tenant isolation over HTTP', () => {
  const withId = schoolRoutes().filter((r) => r.path.includes('/:'));
  it.each(withId.map((r) => [key(r), r] as const))('%s returns 404 for another school', async (_name, route) => {
    const id = idsOfA[prefixOf(route.path)];
    expect(id, `Add a school A record for ${prefixOf(route.path)}`).toBeDefined();
    const res = await adminB.request(route.method, route.path.replace(/:\w+/, id!)).send(bodies[key(route)]?.() ?? {});
    expect([res.status, res.body.error?.code]).toEqual([404, 'NOT_FOUND']);
  });
  const lists = schoolRoutes().filter((r) => r.method === 'get' && !r.path.includes('/:') && !r.path.endsWith('/export'));
  it.each(lists.map((r) => [key(r), r] as const))('%s lists nothing from another school', async (_name, route) => {
    const res = await adminB.get(`${route.path}?pageSize=100`);
    expect(res.status).toBe(200);
    expect(res.text).not.toContain(a.id);
    for (const id of Object.values(idsOfA)) expect(res.text).not.toContain(id);
  });
  it('ignores a school id sent by the client', async () => {
    const res = await adminB.post('/users', { name: 'Placed User', email: `p${Date.now()}@example.test`, schoolId: a.id, roleIds: [b.roles.get('staff')!.id] });
    expect(res.status).toBe(201);
    expect(await runAsSchool(b.id, () => User.count({ where: { id: res.body.data.id } }))).toBe(1);
  });
  it('rejects a role of another school', async () => {
    const res = await adminB.post('/users', { name: 'Wrong Role', email: `w${Date.now()}@example.test`, roleIds: [a.roles.get('staff')!.id] });
    expect(res.status).toBe(404);
  });
});

describe('permission matrix', () => {
  it.each(roleTemplates.map((t) => [t.code, t] as const))('%s is refused every route it has no permission for', async (code, template) => {
    const session = await signIn(b, [code], code === 'parent' || code === 'student' ? code : 'staff');
    for (const route of schoolRoutes().filter((r) => r.access === 'school')) {
      if (route.permission.some((p) => template.permissions.includes(p))) continue;
      const res = await session.request(route.method, route.path.replace(/:\w+/g, crypto.randomUUID())).send({});
      expect([key(route), res.status]).toEqual([key(route), 403]);
    }
  });
  it('refuses every protected route to anonymous users', async () => {
    const { Client } = await import('../helpers/factory.ts');
    for (const route of routeRegistry.filter((r) => r.access !== 'public')) {
      const res = await new Client().request(route.method, route.path.replace(/:\w+/g, crypto.randomUUID())).send({});
      expect([key(route), res.status]).toEqual([key(route), 401]);
    }
  });
  it('keeps the list of public routes deliberate', () => {
    expect(routeRegistry.filter((r) => r.access === 'public').map(key).sort()).toEqual([
      'get /auth/activation', 'get /health/live', 'get /health/ready', 'post /auth/activate', 'post /auth/forgot-password',
      'post /auth/login', 'post /auth/logout', 'post /auth/refresh', 'post /auth/reset-password',
    ]);
  });
});
