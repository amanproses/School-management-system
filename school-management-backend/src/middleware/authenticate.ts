import type { Request } from 'express';
import jwt from 'jsonwebtoken';
import { Op, QueryTypes } from 'sequelize';
import { env } from '../config/env.ts';
import { sequelize } from '../database/connection.ts';
import { RefreshToken, School, User } from '../database/models/index.ts';
import { AuthContext } from '../shared/auth-context.ts';
import { runAsPlatform } from '../shared/context.ts';
import { subscriptionOf } from '../shared/plan-limits.ts';
import { forbidden, unauthorized } from '../shared/errors.ts';
import type { Permission } from '../shared/rbac/catalogue.ts';
import { csrfFor, safeEqual } from '../shared/tokens.ts';

export const ACCESS_COOKIE = 'sms_access';

export async function loadPermissions(userId: string): Promise<Set<string>> {
  const rows = await sequelize.query<{ code: string }>(
    `SELECT DISTINCT p.code FROM user_roles ur
       JOIN roles r ON r.id = ur.role_id AND r.is_active = 1
       JOIN role_permissions rp ON rp.role_id = r.id
       JOIN permissions p ON p.id = rp.permission_id
      WHERE ur.user_id = :userId`,
    { type: QueryTypes.SELECT, replacements: { userId } },
  );
  return new Set(rows.map((r) => r.code));
}

/** Reads the user on every request, so deactivation and permission changes apply immediately. */
export async function authenticateUser(req: Request): Promise<AuthContext> {
  const token = (req.cookies as Record<string, string | undefined>)[ACCESS_COOKIE];
  if (!token) throw unauthorized();
  let claims: { sub?: string; sid?: string };
  try {
    claims = jwt.verify(token, env.JWT_SECRET, { algorithms: ['HS256'] }) as typeof claims;
  } catch {
    throw unauthorized('Your session has expired', 'TOKEN_EXPIRED');
  }
  const { sub, sid } = claims;
  if (!sub || !sid) throw unauthorized();
  const [user, session, permissions] = await Promise.all([
    runAsPlatform(() => User.findByPk(sub)),
    RefreshToken.findOne({
      attributes: ['id'],
      where: { familyId: sid, userId: sub, revokedAt: null, expiresAt: { [Op.gt]: new Date() } },
    }),
    loadPermissions(sub),
  ]);
  if (!user || user.status !== 'active' || !session) throw unauthorized('Your session has ended');
  return new AuthContext({
    userId: user.id, name: user.name, email: user.email, userType: user.userType, schoolId: user.schoolId, sessionId: sid, permissions,
  });
}

const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);
const appOrigin = new URL(env.APP_URL).origin;

export function verifyOrigin(req: Request) {
  const origin = req.get('origin');
  if (!SAFE.has(req.method) && origin && origin !== appOrigin) throw forbidden('Request origin is not allowed', 'BAD_ORIGIN');
}

export function verifyCsrf(req: Request, auth: AuthContext) {
  if (SAFE.has(req.method)) return;
  if (!safeEqual(req.get('x-csrf-token') ?? '', csrfFor(auth.sessionId))) throw forbidden('Security token is missing or invalid', 'CSRF');
}

/**
 * The school always comes from the user's own row, never from the request.
 * After the subscription ends the school can still read its records, but `changing` requests are refused.
 */
export async function verifyTenant(auth: AuthContext, changing = false) {
  if (!auth.schoolId) throw forbidden('This area is for school users', 'NOT_A_SCHOOL_USER');
  const school = await School.findByPk(auth.schoolId, { attributes: ['id', 'status', 'timezone'] });
  if (school?.status !== 'active') throw forbidden('This school account is suspended', 'SCHOOL_SUSPENDED');
  if (changing && (await subscriptionOf(school.id, school.timezone))?.ended)
    throw forbidden('The subscription of this school has ended. Records can be read but not changed until it is renewed.', 'SUBSCRIPTION_ENDED');
  return { timezone: school.timezone };
}

export function authorizePermission(auth: AuthContext, required: Permission | readonly Permission[]) {
  const list = typeof required === 'string' ? [required] : required;
  if (!auth.canAny(list)) throw forbidden();
}
