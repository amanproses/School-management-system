import { AuditLog } from '../database/models/index.ts';
import { getContext } from './context.ts';

type Snapshot = Record<string, unknown>;
interface AuditEntry {
  action: string;
  entityType: string;
  entityId?: string | null;
  summary?: string;
  before?: Snapshot | null;
  after?: Snapshot | null;
  /** For events outside a signed-in request, such as login */
  actor?: { userId: string; name: string };
}
const SECRET = /password|token|secret|hash/i;
const IGNORED = new Set(['updatedAt', 'createdAt', 'deletedAt']);
const plain = (v: unknown): unknown => (v instanceof Date ? v.toISOString() : v);

function clean(snapshot: Snapshot | null | undefined): Snapshot | null {
  if (!snapshot) return null;
  return Object.fromEntries(
    Object.entries(snapshot).filter(([k]) => !IGNORED.has(k)).map(([k, v]) => [k, SECRET.test(k) ? '[redacted]' : plain(v)]),
  );
}

/** Runs in the surrounding transaction, so the log and the change commit or roll back together. */
export async function audit(entry: AuditEntry) {
  const ctx = getContext();
  let before = clean(entry.before);
  let after = clean(entry.after);
  if (before && after) {
    const [b, a] = [before, after];
    const changed = Object.keys(a).filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]));
    before = Object.fromEntries(changed.map((k) => [k, b[k] ?? null]));
    after = Object.fromEntries(changed.map((k) => [k, a[k]]));
    if (changed.length === 0) return;
  }
  await AuditLog.create({
    userId: entry.actor?.userId ?? ctx?.userId ?? null, userName: entry.actor?.name ?? null,
    action: entry.action, entityType: entry.entityType, entityId: entry.entityId ?? null, summary: entry.summary ?? null,
    before, after, ip: ctx?.ip ?? null, requestId: ctx?.requestId ?? null,
    ...(ctx?.platform ? { schoolId: null } : {}),
  });
}
