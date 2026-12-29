import { AsyncLocalStorage } from 'node:async_hooks';

export interface AppContext {
  /** null only when platform is true */
  schoolId: string | null;
  platform: boolean;
  userId: string | null;
  ip: string | null;
  requestId: string | null;
  /** The school's own time zone, which decides what "today" is */
  timezone?: string;
}

const storage = new AsyncLocalStorage<AppContext>();

export class MissingTenantContextError extends Error {
  constructor(model: string) {
    super(`Query on ${model} without a tenant context`);
    this.name = 'MissingTenantContextError';
  }
}

export const getContext = () => storage.getStore();

export function requireSchoolId(source = 'service'): string {
  const ctx = storage.getStore();
  if (!ctx?.schoolId) throw new MissingTenantContextError(source);
  return ctx.schoolId;
}

export const runInContext = <T>(ctx: AppContext, fn: () => T): T => storage.run(ctx, fn);

const base = () => storage.getStore() ?? { userId: null, ip: null, requestId: null };

/** The only way to query across schools. Keep usages few and easy to review. */
export const runAsPlatform = <T>(fn: () => T): T => storage.run({ ...base(), schoolId: null, platform: true }, fn);

export const runAsSchool = <T>(schoolId: string, fn: () => T, timezone?: string): T =>
  storage.run({ ...base(), ...(timezone ? { timezone } : {}), schoolId, platform: false }, fn);
