import type { CookieOptions, Request, Response } from 'express';
import { env, isProduction } from '../../config/env.ts';
import { ACCESS_COOKIE } from '../../middleware/authenticate.ts';
import { unauthorized } from '../../shared/errors.ts';
import { csrfFor } from '../../shared/tokens.ts';
import * as service from './auth.service.ts';

const REFRESH_COOKIE = 'sms_refresh';
const CSRF_COOKIE = 'sms_csrf';
const REFRESH_PATH = '/api/v1/auth';
const common: CookieOptions = { httpOnly: true, secure: isProduction, sameSite: 'lax', path: '/' };

const clientOf = (req: Request) => ({ ip: req.ip ?? 'unknown', userAgent: req.get('user-agent') ?? null });
const refreshToken = (req: Request) => (req.cookies as Record<string, string | undefined>)[REFRESH_COOKIE];

function setSession(res: Response, session: service.IssuedSession) {
  const refreshAge = env.REFRESH_TOKEN_DAYS * 86_400_000;
  res.cookie(ACCESS_COOKIE, session.access, { ...common, maxAge: env.ACCESS_TOKEN_MINUTES * 60_000 });
  res.cookie(REFRESH_COOKIE, session.refresh, { ...common, path: REFRESH_PATH, maxAge: refreshAge });
  res.cookie(CSRF_COOKIE, csrfFor(session.sessionId), { ...common, httpOnly: false, maxAge: refreshAge });
}
function clearSession(res: Response) {
  res.clearCookie(ACCESS_COOKIE, common);
  res.clearCookie(REFRESH_COOKIE, { ...common, path: REFRESH_PATH });
  res.clearCookie(CSRF_COOKIE, { ...common, httpOnly: false });
}

export async function login(req: Request, res: Response, body: { email: string; password: string }) {
  setSession(res, await service.login(body.email, body.password, clientOf(req)));
}
export async function refresh(req: Request, res: Response) {
  const token = refreshToken(req);
  if (!token) throw unauthorized('Please sign in to continue', 'SESSION_ENDED');
  try {
    setSession(res, await service.refresh(token, clientOf(req)));
  } catch (error) {
    clearSession(res);
    throw error;
  }
}
export async function logout(req: Request, res: Response) {
  await service.logout(refreshToken(req));
  clearSession(res);
}
