import jwt from 'jsonwebtoken';
import { Op, QueryTypes } from 'sequelize';
import { env } from '../../config/env.ts';
import { inTransaction, sequelize } from '../../database/connection.ts';
import { LoginAttempt, RefreshToken, Role, School, User, UserToken } from '../../database/models/index.ts';
import { audit } from '../../shared/audit.ts';
import type { AuthContext } from '../../shared/auth-context.ts';
import { runAsPlatform, runAsSchool } from '../../shared/context.ts';
import { AppError, badRequest, forbidden, found, notFound, unauthorized } from '../../shared/errors.ts';
import { sendMail } from '../../shared/mail.ts';
import { hashPassword, verifyPassword } from '../../shared/password.ts';
import { subscriptionOf } from '../../shared/plan-limits.ts';
import { randomToken, sha256 } from '../../shared/tokens.ts';
import { uuid } from '../../shared/uuid.ts';

const MINUTE = 60_000;
const LOCK_WINDOW = 15 * MINUTE;
const MAX_PER_ACCOUNT = 5;
const MAX_PER_IP = 50;
/** Two tabs may refresh at once. A token rotated this recently is a race, not a theft. */
const ROTATION_GRACE = 10_000;

export interface Client { ip: string; userAgent: string | null }
export interface IssuedSession { access: string; refresh: string; sessionId: string }

type UserRow = InstanceType<typeof User>;
const inUserScope = <T>(user: UserRow, fn: () => T) => (user.schoolId ? runAsSchool(user.schoolId, fn) : runAsPlatform(fn));

async function issue(userId: string, familyId: string, client: Client): Promise<IssuedSession> {
  const refresh = randomToken();
  await RefreshToken.create({
    userId, familyId, tokenHash: sha256(refresh), ip: client.ip, userAgent: client.userAgent?.slice(0, 255) ?? null,
    expiresAt: new Date(Date.now() + env.REFRESH_TOKEN_DAYS * 24 * 60 * MINUTE),
  });
  const access = jwt.sign({ sid: familyId }, env.JWT_SECRET, { subject: userId, expiresIn: env.ACCESS_TOKEN_MINUTES * 60, algorithm: 'HS256' });
  return { access, refresh, sessionId: familyId };
}

async function assertSchoolActive(user: UserRow) {
  if (!user.schoolId) return;
  const school = await School.findByPk(user.schoolId);
  if (school?.status !== 'active') throw forbidden('This school account is suspended. Contact the platform team.', 'SCHOOL_SUSPENDED');
}

export async function login(email: string, password: string, client: Client) {
  const since = { [Op.gt]: new Date(Date.now() - LOCK_WINDOW) };
  const lastSuccess = await LoginAttempt.findOne({ where: { email, succeeded: true, createdAt: since }, order: [['createdAt', 'DESC']] });
  const [byAccount, byIp] = await Promise.all([
    LoginAttempt.count({ where: { email, succeeded: false, createdAt: lastSuccess ? { [Op.gt]: lastSuccess.createdAt } : since } }),
    LoginAttempt.count({ where: { ip: client.ip, succeeded: false, createdAt: since } }),
  ]);
  if (byAccount >= MAX_PER_ACCOUNT || byIp >= MAX_PER_IP)
    throw new AppError(429, 'TOO_MANY_ATTEMPTS', 'Too many failed attempts. Try again in 15 minutes or reset your password.');

  const user = await runAsPlatform(() => User.findOne({ where: { email } }));
  const valid = await verifyPassword(user?.passwordHash, password);
  if (!user || !valid || user.status !== 'active') {
    await LoginAttempt.create({ email, ip: client.ip, succeeded: false });
    throw unauthorized('Email or password is incorrect', 'INVALID_CREDENTIALS');
  }
  await assertSchoolActive(user);
  return inTransaction(async () => {
    await LoginAttempt.create({ email, ip: client.ip, succeeded: true });
    // Update the user row before inserting into refresh_tokens to avoid S->X FK lock upgrade deadlocks on concurrent sign-ins.
    await inUserScope(user, async () => {
      await user.update({ lastLoginAt: new Date() });
      await audit({ action: 'auth.login', entityType: 'user', entityId: user.id, actor: { userId: user.id, name: user.name } });
    });
    return issue(user.id, uuid(), client);
  });
}

const revokeFamily = (familyId: string) => RefreshToken.update({ revokedAt: new Date() }, { where: { familyId, revokedAt: null } });

export async function refresh(token: string, client: Client): Promise<IssuedSession> {
  // The outcome is returned, not thrown, inside the transaction so that a revocation is committed.
  const outcome = await inTransaction(async (t) => {
    const row = await RefreshToken.findOne({ where: { tokenHash: sha256(token) }, lock: t.LOCK.UPDATE });
    if (!row || row.revokedAt || row.expiresAt <= new Date()) return null;
    if (row.rotatedAt && Date.now() - row.rotatedAt.getTime() > ROTATION_GRACE) {
      await revokeFamily(row.familyId);
      return null;
    }
    const user = await runAsPlatform(() => User.findByPk(row.userId));
    if (user?.status !== 'active') {
      await revokeFamily(row.familyId);
      return null;
    }
    if (!row.rotatedAt) await row.update({ rotatedAt: new Date() });
    return issue(row.userId, row.familyId, client);
  });
  if (!outcome) throw unauthorized('Your session has ended. Please sign in again.', 'SESSION_ENDED');
  return outcome;
}

export async function logout(token: string | undefined) {
  if (!token) return;
  const row = await RefreshToken.findOne({ where: { tokenHash: sha256(token) } });
  if (row) await revokeFamily(row.familyId);
}

const SUBJECTS = {
  activation: 'Activate your account',
  password_reset: 'Reset your password',
} as const;
const LIFETIME = { activation: 7 * 24 * 60 * MINUTE, password_reset: 60 * MINUTE };

/** Creates a single-use link. Call send() after the surrounding transaction commits. */
export async function createUserToken(user: { id: string; email: string; name: string }, purpose: 'activation' | 'password_reset') {
  const token = randomToken();
  await UserToken.update({ usedAt: new Date() }, { where: { userId: user.id, purpose, usedAt: null } });
  await UserToken.create({ userId: user.id, purpose, tokenHash: sha256(token), expiresAt: new Date(Date.now() + LIFETIME[purpose]) });
  const page = purpose === 'activation' ? 'activate' : 'reset-password';
  const expiry = purpose === 'activation' ? '7 days' : '1 hour';
  return {
    send: () =>
      sendMail({
        to: user.email, subject: SUBJECTS[purpose],
        text: `Hello ${user.name},\n\n${SUBJECTS[purpose]} using this link:\n${env.APP_URL}/${page}?token=${token}\n\nThe link works once and expires in ${expiry}. If you did not expect this message, you can ignore it.`,
      }),
  };
}

export async function forgotPassword(email: string) {
  const user = await runAsPlatform(() => User.findOne({ where: { email } }));
  if (user?.status !== 'active') return;
  const recent = await UserToken.count({ where: { userId: user.id, purpose: 'password_reset', createdAt: { [Op.gt]: new Date(Date.now() - MINUTE) } } });
  if (recent > 0) return;
  const link = await inTransaction(() => createUserToken(user, 'password_reset'));
  // Not awaited, so response time does not reveal that the account exists. sendMail handles its own errors.
  void link.send();
}

async function findToken(token: string, purpose: 'activation' | 'password_reset', lock?: 'UPDATE') {
  const row = await UserToken.findOne({
    where: { usedAt: null, tokenHash: sha256(token), purpose, expiresAt: { [Op.gt]: new Date() } },
    ...(lock ? { lock: true } : {}),
  });
  if (!row) throw badRequest('This link is invalid or has expired. Ask for a new one.');
  return row;
}
export async function inspectActivation(token: string) {
  const row = await findToken(token, 'activation');
  const user = found(await runAsPlatform(() => User.findByPk(row.userId)));
  return { name: user.name, email: user.email };
}

export async function setPasswordWithToken(token: string, password: string, purpose: 'activation' | 'password_reset') {
  const passwordHash = await hashPassword(password);
  await inTransaction(async () => {
    const row = await findToken(token, purpose, 'UPDATE');
    const user = found(await runAsPlatform(() => User.findByPk(row.userId)));
    if (user.status !== (purpose === 'activation' ? 'invited' : 'active')) throw badRequest('This account cannot use this link');
    await row.update({ usedAt: new Date() });
    await inUserScope(user, async () => {
      await user.update({ passwordHash, passwordChangedAt: new Date(), status: 'active' });
      await audit({ action: `auth.${purpose}`, entityType: 'user', entityId: user.id, actor: { userId: user.id, name: user.name } });
    });
    await RefreshToken.update({ revokedAt: new Date() }, { where: { userId: user.id, revokedAt: null } });
  });
}

/** For testing without email. Replaces the password of the school's first administrator and returns it once. Only the hash is stored. */
export async function createTestPassword(schoolId: string) {
  if (!env.TEST_PASSWORDS_ENABLED) throw forbidden('Test passwords are turned off', 'TEST_PASSWORDS_OFF');
  const password = `Test1-${randomToken().slice(0, 12)}`;
  const passwordHash = await hashPassword(password);
  return inTransaction(async () => {
    const user = found(await runAsPlatform(() => User.findOne({
      where: { schoolId, status: ['active', 'invited'] }, order: [['createdAt', 'ASC'], ['id', 'ASC']],
      include: [{ model: Role, as: 'roles', where: { code: 'school_admin' }, through: { attributes: [] } }],
    })), 'School administrator');
    await inUserScope(user, async () => {
      await user.update({ passwordHash, passwordChangedAt: new Date(), status: 'active' });
      await audit({ action: 'auth.test_password', entityType: 'user', entityId: user.id, summary: user.email });
    });
    await UserToken.update({ usedAt: new Date() }, { where: { userId: user.id, usedAt: null } });
    await RefreshToken.update({ revokedAt: new Date() }, { where: { userId: user.id, revokedAt: null } });
    return { name: user.name, email: user.email, password };
  });
}

export async function changePassword(auth: AuthContext, currentPassword: string, newPassword: string) {
  const user = found(await runAsPlatform(() => User.findByPk(auth.userId)));
  if (!(await verifyPassword(user.passwordHash, currentPassword))) throw badRequest('Current password is incorrect');
  const passwordHash = await hashPassword(newPassword);
  await inTransaction(() =>
    inUserScope(user, async () => {
      await user.update({ passwordHash, passwordChangedAt: new Date() });
      await RefreshToken.update({ revokedAt: new Date() }, { where: { userId: user.id, revokedAt: null, familyId: { [Op.ne]: auth.sessionId } } });
      await audit({ action: 'auth.password_change', entityType: 'user', entityId: user.id });
    }),
  );
}

type Dashboard = 'platform' | 'school' | 'principal' | 'teacher' | 'accountant' | 'parent' | 'student' | 'staff';
const DASHBOARD_BY_ROLE: [string, Dashboard][] = [
  ['school_admin', 'school'], ['principal', 'principal'], ['vice_principal', 'principal'], ['accountant', 'accountant'], ['teacher', 'teacher'],
];

export async function profile(auth: AuthContext) {
  const { user, roles, school } = await runAsPlatform(async () => {
    const row = found(await User.findByPk(auth.userId, { include: [{ model: Role, as: 'roles', through: { attributes: [] } }] }));
    return {
      user: row,
      roles: (row.get('roles') as InstanceType<typeof Role>[]).filter((r) => r.isActive),
      school: row.schoolId ? await School.findByPk(row.schoolId) : null,
    };
  });
  const codes = new Set(roles.map((r) => r.code));
  const dashboard: Dashboard =
    auth.userType !== 'staff' ? auth.userType : (DASHBOARD_BY_ROLE.find(([code]) => codes.has(code))?.[1] ?? 'staff');
  return {
    user: { id: user.id, name: user.name, email: user.email, phone: user.phone, userType: user.userType, avatarFileId: user.avatarFileId },
    roles: roles.map((r) => ({ id: r.id, code: r.code, name: r.name })),
    permissions: [...auth.permissions].sort(),
    dashboard,
    school: school && {
      id: school.id, name: school.name, code: school.code, logoFileId: school.logoFileId, brandColor: school.brandColor,
      timezone: school.timezone, currency: school.currency, locale: school.locale, onboarded: Boolean(school.onboardingCompletedAt),
      subscription: await subscriptionOf(school.id, school.timezone),
    },
  };
}

export async function listSessions(auth: AuthContext) {
  const rows = await sequelize.query<{ id: string; ip: string | null; userAgent: string | null; startedAt: Date; lastUsedAt: Date }>(
    `SELECT family_id AS id, MAX(ip) AS ip, MAX(user_agent) AS userAgent, MIN(created_at) AS startedAt, MAX(created_at) AS lastUsedAt
       FROM refresh_tokens WHERE user_id = :userId GROUP BY family_id
     HAVING SUM(revoked_at IS NULL AND expires_at > UTC_TIMESTAMP()) > 0 ORDER BY lastUsedAt DESC`,
    { type: QueryTypes.SELECT, replacements: { userId: auth.userId } },
  );
  return rows.map((r) => ({ ...r, current: r.id === auth.sessionId }));
}
export async function revokeSession(auth: AuthContext, familyId: string) {
  const [count] = await RefreshToken.update({ revokedAt: new Date() }, { where: { familyId, userId: auth.userId, revokedAt: null } });
  if (!count) throw notFound('Session');
}
