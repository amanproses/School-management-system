import { randomBytes } from 'node:crypto';
import supertest from 'supertest';
import { createApp } from '../../src/app.ts';
import { School, User, UserRole } from '../../src/database/models/index.ts';
import { runAsPlatform, runAsSchool } from '../../src/shared/context.ts';
import { hashPassword } from '../../src/shared/password.ts';
import { provisionSchoolRoles, syncPlatformRole } from '../../src/shared/rbac/provision.ts';

export const app = createApp();
export const PASSWORD = 'Correct-horse-9';
const passwordHash = hashPassword(PASSWORD);
/** Random, because test files share a database and the system gives the same process id to more than one of them. */
export const unique = (prefix: string) => `${prefix}${randomBytes(6).toString('hex')}`;

export async function makeSchool(name = 'Test School') {
  const code = unique('S');
  const school = await School.create({ name: `${name} ${code}`, code, email: `${code}@school.test`, phone: '+91 9000000000', onboardingCompletedAt: new Date(), timezone: 'UTC' });
  return { school, id: school.id, roles: await provisionSchoolRoles(school.id) };
}
export type TestSchool = Awaited<ReturnType<typeof makeSchool>>;

export async function makeUser(school: TestSchool | null, roleCodes: string[], userType: 'platform' | 'staff' | 'parent' | 'student' = 'staff') {
  const email = `${unique('u')}@example.test`;
  const create = async () => {
    const user = await User.create({ email, name: `User ${email}`, userType, status: 'active', passwordHash: await passwordHash, ...(school ? {} : { schoolId: null }) });
    const ids = school ? roleCodes.map((c) => school.roles.get(c)!.id) : [(await syncPlatformRole()).id];
    await UserRole.bulkCreate(ids.map((roleId) => ({ userId: user.id, roleId })));
    return user;
  };
  return school ? runAsSchool(school.id, create) : runAsPlatform(create);
}

type Method = 'get' | 'post' | 'put' | 'patch' | 'delete';
export class Client {
  private readonly agent = supertest.agent(app);
  private csrf = '';
  async login(email: string, password = PASSWORD) {
    const res = await this.agent.post('/api/v1/auth/login').send({ email, password });
    this.readCsrf(res);
    return res;
  }
  readCsrf(res: supertest.Response) {
    const cookie = ([res.headers['set-cookie']].flat() as (string | undefined)[]).find((c) => c?.startsWith('sms_csrf='));
    if (cookie) this.csrf = decodeURIComponent(cookie.split(';')[0]!.slice('sms_csrf='.length));
  }
  request(method: Method, path: string) {
    return this.agent[method](`/api/v1${path}`).set('X-CSRF-Token', this.csrf);
  }
  raw(method: Method, path: string) {
    return this.agent[method](`/api/v1${path}`);
  }
  get = (path: string) => this.request('get', path);
  post = (path: string, body?: object) => this.request('post', path).send(body);
  put = (path: string, body?: object) => this.request('put', path).send(body);
  patch = (path: string, body?: object) => this.request('patch', path).send(body);
  delete = (path: string) => this.request('delete', path);
}
export async function signIn(school: TestSchool | null, roles: string[], userType?: 'platform' | 'staff' | 'parent' | 'student') {
  const user = await makeUser(school, roles, userType);
  const client = new Client();
  const res = await client.login(user.email);
  if (res.status !== 200) throw new Error(`Test sign-in failed: ${res.status} ${res.text}`);
  return Object.assign(client, { user });
}
