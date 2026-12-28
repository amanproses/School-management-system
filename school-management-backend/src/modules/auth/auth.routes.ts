import { rateLimit } from 'express-rate-limit';
import { env } from '../../config/env.ts';
import { createRouter } from '../../shared/http/router.ts';
import * as controller from './auth.controller.ts';
import * as service from './auth.service.ts';
import * as v from './auth.validator.ts';

const limit = (max: number) =>
  rateLimit({
    windowMs: 15 * 60_000, limit: max, standardHeaders: 'draft-8', legacyHeaders: false, skip: () => env.NODE_ENV === 'test',
    handler: (_req, res) => void res.status(429).json({ success: false, error: { code: 'TOO_MANY_REQUESTS', message: 'Too many requests. Try again later.' } }),
  });

export const authRoutes = createRouter('/auth');
const r = authRoutes;
const open = { access: 'public' } as const;
const own = { access: 'signed-in', reason: 'Acts only on the signed-in account' } as const;

r.post('/login', { ...open, body: v.loginSchema, use: [limit(100)] }, ({ req, res, body }) => controller.login(req, res, body));
r.post('/refresh', { ...open, use: [limit(300)] }, ({ req, res }) => controller.refresh(req, res));
r.post('/logout', open, ({ req, res }) => controller.logout(req, res));
r.post('/forgot-password', { ...open, body: v.forgotSchema, use: [limit(20)] }, ({ body }) => service.forgotPassword(body.email));
r.post('/reset-password', { ...open, body: v.tokenPasswordSchema, use: [limit(20)] }, ({ body }) =>
  service.setPasswordWithToken(body.token, body.password, 'password_reset'));
r.get('/activation', { ...open, query: v.tokenQuery, use: [limit(50)] }, ({ query }) => service.inspectActivation(query.token));
r.post('/activate', { ...open, body: v.tokenPasswordSchema, use: [limit(20)] }, ({ body }) =>
  service.setPasswordWithToken(body.token, body.password, 'activation'));
r.get('/me', own, ({ auth }) => service.profile(auth));
r.post('/change-password', { ...own, body: v.changePasswordSchema, use: [limit(20)] }, ({ auth, body }) =>
  service.changePassword(auth, body.currentPassword, body.newPassword));
r.get('/sessions', own, ({ auth }) => service.listSessions(auth));
r.delete('/sessions/:id', { ...own, params: v.sessionParams }, ({ auth, params }) => service.revokeSession(auth, params.id));
