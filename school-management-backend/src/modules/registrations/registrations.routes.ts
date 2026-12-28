import { rateLimit } from 'express-rate-limit';
import { env } from '../../config/env.ts';
import { createRouter } from '../../shared/http/router.ts';
import { getSettings } from '../platform/settings.service.ts';
import * as service from './registrations.service.ts';
import { registrationSchema } from './registrations.validator.ts';

const limit = rateLimit({
  windowMs: 60 * 60_000, limit: 10, standardHeaders: 'draft-8', legacyHeaders: false, skip: () => env.NODE_ENV === 'test',
  handler: (_req, res) => void res.status(429).json({ success: false, error: { code: 'TOO_MANY_REQUESTS', message: 'Too many applications from this network. Try again later.' } }),
});
export const registrationRoutes = createRouter('/registrations');
registrationRoutes.get('/info', { access: 'public' }, () => getSettings());
registrationRoutes.post('/', { access: 'public', body: registrationSchema, use: [limit], status: 201 }, ({ body }) => service.submit(body));
