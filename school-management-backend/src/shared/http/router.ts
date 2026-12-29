import { Router, type Request, type Response } from 'express';
import type { RateLimitRequestHandler } from 'express-rate-limit';
import { z } from 'zod';
import { authenticateUser, authorizePermission, verifyCsrf, verifyOrigin, verifyTenant } from '../../middleware/authenticate.ts';
import type { AuthContext } from '../auth-context.ts';
import { getContext, runInContext } from '../context.ts';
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

interface Origin { ip: string | null; requestId: string | null; /** A request that writes is refused after the subscription ends */ changing: boolean }
/**
 * The checks between knowing the user and running code for them: the school is active and the permission is held.
 * The code then runs limited to that school. Requests and the assistant both pass through here, so their rules cannot drift apart.
 */
export async function runGuarded<T>(auth: AuthContext | undefined, access: Access, origin: Origin, fn: () => T | Promise<T>): Promise<T> {
  let timezone: string | undefined;
  if (access.access !== 'public') {
    if (!auth) throw new Error('A signed-in user is required');
    if (access.access === 'school' || access.access === 'school-member') ({ timezone } = await verifyTenant(auth, access.access === 'school' && origin.changing));
    if ('permission' in access) authorizePermission(auth, [access.permission].flat() as Permission[]);
  }
  return runInContext(
    { schoolId: auth?.schoolId ?? null, platform: access.access === 'platform', userId: auth?.userId ?? null, ip: origin.ip, requestId: origin.requestId, timezone },
    async () => fn(),
  );
}
/** Runs a read on the server's own initiative for a user, such as a question to the assistant. */
export const readAs = <T>(auth: AuthContext, access: Exclude<Access, { access: 'public' }>, fn: () => T | Promise<T>) =>
  runGuarded(auth, access, { ip: getContext()?.ip ?? null, requestId: getContext()?.requestId ?? null, changing: false }, fn);

export interface RouteInput { params?: Record<string, unknown>; query?: Record<string, unknown> }
const readers = new Map<string, (auth: AuthContext, input: RouteInput) => Promise<unknown>>();
/** Calls a GET route from inside the server with its own access check, validation and record scope. Only reads can be called. */
export async function callRoute(auth: AuthContext, path: string, input: RouteInput = {}): Promise<unknown> {
  const read = readers.get(path);
  if (!read) throw new Error(`No signed-in GET route ${path}`);
  return read(auth, input);
}
/** Stands in for the request and response, which do not exist here. A route that sends a file must not be called this way. */
const noHttp = (what: string) => new Proxy({}, { get: () => { throw new Error(`This route needs an HTTP ${what}`); } });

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

      const { access } = options;
      if (method === 'get' && access !== 'public')
        readers.set(`${prefix}${path === '/' ? '' : path}`, (auth, input) =>
          readAs(auth, options, () => handler({
            req: noHttp('request'), res: noHttp('response'), auth,
            params: options.params?.parse(input.params ?? {}), query: options.query?.parse(input.query ?? {}), body: undefined,
          } as unknown as HandlerArgs<P, Q, B, A>)));

      const handle = async (req: Request, res: Response) => {
        verifyOrigin(req);
        let auth: AuthContext | undefined;
        if (options.access !== 'public') {
          auth = await authenticateUser(req);
          verifyCsrf(req, auth);
        }
        // Validation runs inside the context too, because rules such as "not in the future" need the school's date.
        const parse = () => ({
          req, res, auth,
          params: options.params?.parse(req.params),
          query: options.query?.parse(req.query),
          body: options.body?.parse(req.body ?? {}),
        }) as HandlerArgs<P, Q, B, A>;

        const result = await runGuarded(auth, options, { ip: req.ip ?? null, requestId: String(req.id ?? ''), changing: req.method !== 'GET' }, () => handler(parse()));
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
