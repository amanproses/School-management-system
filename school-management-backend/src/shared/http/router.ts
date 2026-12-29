import { Router, type Request, type Response } from 'express';
import type { RateLimitRequestHandler } from 'express-rate-limit';
import { z } from 'zod';
import { authenticateUser, authorizePermission, verifyCsrf, verifyOrigin, verifyTenant } from '../../middleware/authenticate.ts';
import type { AuthContext } from '../auth-context.ts';
import { runInContext } from '../context.ts';
import type { Permission } from '../rbac/catalogue.ts';

type Schema = z.ZodType;
type Out<S> = S extends Schema ? z.output<S> : undefined;
type Method = 'get' | 'post' | 'put' | 'patch' | 'delete';

interface Common<P, Q, B> {
  params?: P;
  query?: Q;
  body?: B;
  status?: number;
  /** Express middleware such as rate limits or upload parsing */
  use?: (RateLimitRequestHandler | import('express').RequestHandler)[];
}
type Access =
  | { access: 'public' }
  /** Any signed-in user, school or platform. State why no permission is needed. */
  | { access: 'signed-in'; reason: string }
  | { access: 'school' | 'platform'; permission: Permission | readonly Permission[] }
  /** Any user of an active school. State why no permission is needed. */
  | { access: 'school-member'; reason: string };

export interface HandlerArgs<P, Q, B, A> {
  req: Request;
  res: Response;
  params: Out<P>;
  query: Out<Q>;
  body: Out<B>;
  auth: A extends { access: 'public' } ? undefined : AuthContext;
}
export interface RouteInfo {
  method: Method;
  path: string;
  access: Access['access'];
  permission: readonly Permission[];
}
export const routeRegistry: RouteInfo[] = [];

export class Paged<T> {
  readonly rows: T[];
  readonly meta: { page: number; pageSize: number; total: number };
  constructor(rows: T[], meta: { page: number; pageSize: number; total: number }) {
    this.rows = rows;
    this.meta = meta;
  }
}

/** Every route must declare its access level, so none can be published without an authorization decision. */
export function createRouter(prefix: string) {
  const router = Router();
  const add =
    (method: Method) =>
    <const A extends Access, P extends Schema | undefined = undefined, Q extends Schema | undefined = undefined, B extends Schema | undefined = undefined>(
      path: string,
      options: A & Common<P, Q, B>,
      handler: (args: HandlerArgs<P, Q, B, A>) => unknown,
    ) => {
      const permission = 'permission' in options ? [options.permission].flat() : [];
      routeRegistry.push({ method, path: `${prefix}${path === '/' ? '' : path}`, access: options.access, permission: permission as Permission[] });

      const handle = async (req: Request, res: Response) => {
        verifyOrigin(req);
        let auth: AuthContext | undefined;
        let timezone: string | undefined;
        if (options.access !== 'public') {
          auth = await authenticateUser(req);
          verifyCsrf(req, auth);
          if (options.access === 'school' || options.access === 'school-member') ({ timezone } = await verifyTenant(auth, options.access === 'school' && req.method !== 'GET'));
          if (permission.length) authorizePermission(auth, permission as Permission[]);
        }
        // Validation runs inside the context too, because rules such as "not in the future" need the school's date.
        const parse = () => ({
          req, res, auth,
          params: options.params?.parse(req.params),
          query: options.query?.parse(req.query),
          body: options.body?.parse(req.body ?? {}),
        }) as HandlerArgs<P, Q, B, A>;

        const result = await runInContext(
          {
            schoolId: auth?.schoolId ?? null,
            platform: options.access === 'platform',
            userId: auth?.userId ?? null,
            ip: req.ip ?? null,
            requestId: String(req.id ?? ''),
            timezone,
          },
          async () => handler(parse()),
        );
        if (res.headersSent) return;
        res.status(options.status ?? 200);
        if (result instanceof Paged) res.json({ success: true, data: result.rows, meta: result.meta });
        else res.json({ success: true, data: result ?? null });
      };
      router[method](path, ...(options.use ?? []), handle);
    };
  return { router, prefix, get: add('get'), post: add('post'), put: add('put'), patch: add('patch'), delete: add('delete') };
}
export type ApiRouter = ReturnType<typeof createRouter>;
export const idParams = z.object({ id: z.uuid() });
