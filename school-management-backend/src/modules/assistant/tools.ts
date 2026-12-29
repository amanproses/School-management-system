import { z } from 'zod';
import { logger } from '../../config/logger.ts';
import type { AuthContext } from '../../shared/auth-context.ts';
import { AppError, badRequest } from '../../shared/errors.ts';
import { summarizeRoute } from '../../shared/grid/export.ts';
import { MEASURES } from '../../shared/grid/summary.ts';
import { callRoute, Paged } from '../../shared/http/router.ts';
import type { Permission } from '../../shared/rbac/catalogue.ts';
import { datasets, datasetsFor, definitionOf, fieldsFor, valuesOf } from './datasets.ts';

/**
 * What the assistant can do. Every tool only reads, and reads through the routes the screens use,
 * so permissions, record scope and school isolation are the ones of the signed-in user.
 * Nothing here depends on which AI service is used.
 */
export interface ToolDefinition { name: string; description: string; inputSchema: Record<string, unknown> }
export type ToolResult =
  | { ok: true; data: unknown; /** Screen where the user can check the answer */ page: string; checkedAt: string }
  | { ok: false; error: { code: string; message: string } };

type Json = Record<string, unknown>;
interface Tool<S extends z.ZodType = z.ZodType> {
  describe: (auth: AuthContext) => string;
  /** Narrowed to what the user may read, so the model is not offered the rest */
  schema: (auth: AuthContext) => S;
  available: (auth: AuthContext) => boolean;
  run: (auth: AuthContext, input: z.output<S>) => Promise<{ data: unknown; page: string }>;
}
const tool = <S extends z.ZodType>(t: Tool<S>) => t as unknown as Tool;

const MAX_ROWS = 50;
const MAX_TEXT = 1500;
/** Records become plain values, and long texts are cut so that one record cannot fill the conversation. */
const plain = <T = Json>(value: unknown): T =>
  JSON.parse(JSON.stringify(value ?? null, (_key, v: unknown) => (typeof v === 'string' && v.length > MAX_TEXT ? `${v.slice(0, MAX_TEXT)}… (shortened)` : v))) as T;
const only = (row: Json | null | undefined, keys: readonly string[]) => Object.fromEntries(keys.filter((k) => row?.[k] !== undefined).map((k) => [k, row![k]]));
const read = async <T = Json>(auth: AuthContext, path: string, input?: Parameters<typeof callRoute>[2]) => plain<T>(await callRoute(auth, path, input));
const pageOf = (name: string, auth: AuthContext) => { const { page } = datasets[name]!; return typeof page === 'string' ? page : page(auth); };

const scalar = z.union([z.string().max(200), z.number(), z.boolean()]);
const dataset = (auth: AuthContext) => z.string().refine((v) => datasetsFor(auth).includes(v), { error: () => `It is one of: ${datasetsFor(auth).join(', ')}` }).describe('A name from the list of datasets');
const filters = z.array(z.strictObject({ field: z.string().max(60), operator: z.string().max(20), value: z.union([scalar, z.array(scalar).max(100)]).optional() })).max(10).optional().describe('All conditions must match');
const search = z.string().trim().max(100).optional().describe('Looks for this text in names and numbers');

function describeDatasets(auth: AuthContext) {
  return datasetsFor(auth).map((name) => {
    const def = definitionOf(name);
    const fields = fieldsFor(name, auth).map((key) => { const { type } = def.fields[key]!; return type === 'text' ? key : `${key}(${type === 'enum' ? (valuesOf(def, key)?.join('|') ?? type) : type})`; });
    return `- ${name}: ${datasets[name]!.about}. Fields: ${fields.join(', ')}`;
  }).join('\n');
}
const FILTER_HELP = `A field without a type is text. Operators: equals, not_equals, is_empty, is_not_empty; text also contains, starts_with; numbers and dates also gt, gte, lt, lte, between (two values); (a|b|c) fields take in or not_in with a list. Dates are YYYY-MM-DD. Example: {"field":"className","operator":"equals","value":"Class 2"}`;

function known(name: string, auth: AuthContext, key: string) {
  const fields = fieldsFor(name, auth);
  if (!fields.includes(key)) throw badRequest(`${name} has no field ${key}. It has: ${fields.join(', ')}`);
}
/** Checks conditions against the fields offered, then writes them the way the lists expect. */
function toFilter(name: string, auth: AuthContext, conditions: z.output<typeof filters>) {
  if (!conditions?.length) return undefined;
  const def = definitionOf(name);
  return {
    op: 'and' as const,
    conditions: conditions.map(({ field, operator, value }) => {
      known(name, auth, field);
      if (def.fields[field]!.type !== 'enum') return { field, operator, value };
      const chosen = [value ?? []].flat();
      const values = valuesOf(def, field);
      const wrong = values && chosen.find((v) => !values.includes(String(v)));
      if (wrong !== undefined) throw badRequest(`${field} cannot be ${String(wrong)}. It is one of: ${values!.join(', ')}`);
      return { field, operator: operator === 'equals' ? 'in' : operator === 'not_equals' ? 'not_in' : operator, value: chosen };
    }),
  };
}
const NOTHING = 'No records match. The name or filter may be written differently, or the user may not have access to such records.';

const searchRecords = tool({
  available: (auth) => datasetsFor(auth).length > 0,
  schema: (auth) => z.strictObject({
    dataset: dataset(auth), search, filters,
    sort: z.string().max(100).optional().describe('field:asc or field:desc'),
    fields: z.array(z.string().max(60)).max(20).optional().describe('Only these fields. Leave out for all'),
    page: z.number().int().min(1).max(1000).default(1), limit: z.number().int().min(1).max(MAX_ROWS).default(20),
  }),
  describe: (auth) => `Finds records and lists them. "total" is the exact number that match, even when fewer are listed. For sums, averages or numbers per group use summarize_records and do not add up rows yourself.\n${FILTER_HELP}\nDatasets:\n${describeDatasets(auth)}`,
  run: async (auth, input) => {
    const name = input.dataset;
    const { route, extra = [] } = datasets[name]!;
    for (const key of [...(input.fields ?? []), ...(input.sort ? [input.sort.split(':')[0]!] : [])]) known(name, auth, key);
    const filter = toFilter(name, auth, input.filters);
    const result = await callRoute(auth, route, { query: { page: input.page, pageSize: input.limit, search: input.search || undefined, sort: input.sort, filter: filter && JSON.stringify(filter) } }) as Paged<Json>;
    const keys = ['id', ...(input.fields ?? fieldsFor(name, auth)), ...extra];
    const { total } = result.meta;
    return { data: { total, listed: result.rows.length, page: input.page, records: plain<Json[]>(result.rows).map((row) => only(row, keys)), ...(total ? {} : { note: NOTHING }) }, page: pageOf(name, auth) };
  },
});

const summarizeRecords = tool({
  available: (auth) => datasetsFor(auth).length > 0,
  schema: (auth) => z.strictObject({
    dataset: dataset(auth), search, filters,
    measures: z.array(z.strictObject({ field: z.string().max(60), measure: z.enum(MEASURES) })).max(5).optional().describe('For number and money fields. The count is always given'),
    groupBy: z.string().max(70).optional().describe('A field, or field:month for a date field'),
    limit: z.number().int().min(1).max(100).default(50).describe('Most groups to return'),
  }),
  describe: () => `Counts records and works out exact sums, averages, smallest and largest values in the database, for all matching records or for each group. Use it for every "how many" and "how much" question. It has the same datasets, fields and filters as search_records.`,
  run: async (auth, input) => {
    const name = input.dataset;
    for (const key of [...(input.measures ?? []).map((m) => m.field), ...(input.groupBy ? [input.groupBy.split(':')[0]!] : [])]) known(name, auth, key);
    const data = await summarizeRoute(auth, datasets[name]!.route, { search: input.search || undefined, filter: toFilter(name, auth, input.filters), measures: input.measures, groupBy: input.groupBy, limit: input.limit });
    return { data: { ...data, ...(data.total.count ? {} : { note: NOTHING }) }, page: pageOf(name, auth) };
  },
});

/** Sections of the student overview, each with the permission of its own route. */
const overviewParts: Record<string, { permission: Permission; load: (auth: AuthContext, id: string) => Promise<unknown> }> = {
  attendance: {
    permission: 'attendance.view',
    load: async (auth, id) => {
      const d = await read<Json & { days: Json[] }>(auth, '/attendance/students/:id', { params: { id } });
      return { ...only(d, ['session', 'counts', 'total', 'percent']), recentNotPresent: d.days.filter((x) => x.status !== 'present').slice(0, 10).map((x) => only(x, ['date', 'status'])) };
    },
  },
  fees: {
    permission: 'fee.view',
    load: async (auth, id) => {
      const d = await read<{ totals: Json; invoices: Json[]; payments: Json[] }>(auth, '/fees/students/:id', { params: { id } });
      const open = d.invoices.filter((i) => Number(i.balance) > 0);
      return {
        totals: d.totals, unpaidInvoices: open.length, unpaid: open.slice(0, 20).map((i) => only(i, ['id', 'invoiceNumber', 'title', 'dueOn', 'total', 'paid', 'balance', 'status'])),
        latestPayments: d.payments.slice(0, 5).map((p) => only(p, ['receiptNumber', 'paidOn', 'amount', 'method', 'refunded'])),
      };
    },
  },
  results: {
    permission: 'exam.view',
    load: async (auth, id) => (await read<(Json & { content: { exam: string; session: string; className: string; lines: Json[] } })[]>(auth, '/exams/students/:id', { params: { id } })).slice(0, 6).map((c) => ({
      ...only(c.content, ['exam', 'session', 'className']), ...only(c, ['total', 'maxTotal', 'percentage', 'grade', 'result']), subjects: c.content.lines.map((l) => only(l, ['subject', 'status', 'marks', 'maxMarks', 'passMarks', 'grade', 'passed'])),
    })),
  },
  transport: {
    permission: 'transport.view',
    load: async (auth, id) => (await read<(Json & { session: Json; route: Json & { vehicle: Json | null; driver: Json | null }; stop: Json })[]>(auth, '/transport/students/:id', { params: { id } })).filter((t) => t.status === 'active').map((t) => ({
      session: t.session?.name, route: t.route?.name, stop: only(t.stop, ['name', 'pickupTime', 'dropTime']), vehicle: t.route?.vehicle?.registrationNumber ?? null, driver: only(t.route?.driver, ['name', 'phone']), startsOn: t.startsOn,
    })),
  },
};
const isFamily = (auth: AuthContext) => auth.userType === 'parent' || auth.userType === 'student';
const studentOverview = tool({
  available: (auth) => auth.can('student.view'),
  schema: (auth) => { const id = z.uuid().describe('The id from the students dataset'); return z.strictObject({ studentId: isFamily(auth) ? id.optional() : id }); },
  describe: (auth) => `Everything about one student in the current session: class, attendance percent, fees owed, published results and transport. ${isFamily(auth) ? 'Without an id it is the student of this user: use it for "my" and "my child" questions.' : 'Find the id first with search_records on students.'} "notAvailable" names parts this user may not see: say so, and do not say there is nothing.`,
  run: async (auth, { studentId }) => {
    let id = studentId;
    if (!id) {
      const own = plain<Json[]>((await callRoute(auth, datasets.students!.route, { query: { page: 1, pageSize: 20 } }) as Paged<Json>).rows);
      if (own.length !== 1) return { data: own.length ? { children: own.map((s) => only(s, ['id', 'fullName', 'className'])), note: 'There is more than one child. Call this again with the studentId of the child in the question, or of each child.' } : { note: 'No student is linked to this user.' }, page: '/app' };
      id = String(own[0]!.id);
    }
    const s = await read<Json & { enrollments: (Json & { session: Json; class: Json; section: Json })[] }>(auth, '/students/:id', { params: { id } });
    const now = s.enrollments.find((e) => e.id === s.currentEnrollmentId);
    const parts = Object.entries(overviewParts);
    const allowed = parts.filter(([, p]) => auth.can(p.permission));
    const loaded = await Promise.all(allowed.map(async ([key, p]) => [key, await p.load(auth, id)] as const));
    return {
      data: {
        student: { ...only(s, ['id', ...['fullName', 'admissionNumber', 'status', 'admittedOn']]), className: now?.class.name ?? null, sectionName: now?.section.name ?? null, sectionId: now?.sectionId ?? null, rollNumber: now?.rollNumber ?? null, session: now?.session.name ?? null },
        ...Object.fromEntries(loaded), notAvailable: parts.filter(([, p]) => !auth.can(p.permission)).map(([key]) => key),
      },
      page: auth.userType === 'staff' ? `/app/students/${id}` : '/app',
    };
  },
});

const detailKinds = {
  homework: {
    permission: 'homework.view', page: '/app/homework',
    load: async (auth: AuthContext, id: string) => {
      const d = await read<Json & { subject: Json; section: Json & { class: Json }; creator: Json | null; work: (Json & { submission: Json | null })[] }>(auth, '/homework/:id', { params: { id } });
      const handedIn = d.work.filter((w) => w.submission).length;
      return {
        ...only(d, ['title', 'instructions', 'assignedOn', 'dueOn', 'allowLate', 'maxMarks']), subject: d.subject.name, className: d.section.class.name, sectionName: d.section.name, teacher: d.creator?.name ?? null,
        students: d.work.length, handedIn, notHandedIn: d.work.length - handedIn,
        work: d.work.slice(0, 100).map((w) => ({ student: w.fullName, status: w.submission?.status ?? 'not_handed_in', ...only(w.submission, ['isLate', 'marks', 'feedback']) })),
      };
    },
  },
  exam: {
    permission: 'exam.view', page: '/app/exams',
    load: async (auth: AuthContext, id: string) => {
      const d = await read<Json & { type: Json; session: Json; classes: Json[]; papers: (Json & { subject: Json; room: Json | null })[] }>(auth, '/exams/:id', { params: { id } });
      const names = new Map(d.classes.map((c) => [c.id, c.name]));
      return {
        ...only(d, ['name', 'startsOn', 'endsOn', 'status', 'publishedAt']), type: d.type.name, session: d.session.name, classes: [...names.values()], ...(d.progress ? { markSheets: d.progress } : {}),
        papers: d.papers.map((p) => ({ className: names.get(p.classId), subject: p.subject.name, ...only(p, ['date', 'startsAt', 'endsAt', 'maxMarks', 'passMarks']), room: p.room?.name ?? null })),
      };
    },
  },
  invoice: {
    permission: 'fee.view', page: '/app/fees/invoices',
    load: async (auth: AuthContext, id: string) => {
      const d = await read<Json & { student: Json; items: Json[]; allocations: (Json & { payment: Json })[] }>(auth, '/fees/invoices/:id', { params: { id } });
      return {
        ...only(d, ['invoiceNumber', 'title', 'status', 'issuedOn', 'dueOn', 'subtotal', 'discount', 'total', 'paid', 'waived', 'balance']), student: d.student.fullName, items: d.items.map((i) => only(i, ['description', 'amount'])),
        payments: d.allocations.map((a) => ({ ...only(a, ['amount', 'refunded']), ...only(a.payment, ['receiptNumber', 'paidOn', 'method']) })),
      };
    },
  },
} satisfies Record<string, { permission: Permission; page: string; load: (auth: AuthContext, id: string) => Promise<unknown> }>;
type Kind = keyof typeof detailKinds;
const kindsFor = (auth: AuthContext) => (Object.keys(detailKinds) as Kind[]).filter((k) => auth.can(detailKinds[k].permission));
const getDetails = tool({
  available: (auth) => kindsFor(auth).length > 0,
  schema: (auth) => z.strictObject({ kind: z.enum(kindsFor(auth) as [Kind, ...Kind[]]), id: z.uuid().describe('The id from search_records') }),
  describe: () => 'Opens one record: the instructions and hand-ins of homework, the date sheet of an exam, or the lines and payments of an invoice.',
  run: async (auth, { kind, id }) => ({ data: await detailKinds[kind].load(auth, id), page: kind === 'invoice' ? detailKinds[kind].page : `${detailKinds[kind].page}/${id}` }),
});

const DAYS = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const getTimetable = tool({
  available: (auth) => auth.can('timetable.view'),
  schema: () => z.strictObject({ sectionId: z.uuid().optional(), employeeId: z.uuid().optional() }),
  describe: () => 'The weekly timetable. Without an id it is the user’s own: a teacher’s lessons, a student’s class, or the class of each child. With a sectionId or employeeId it is that section or teacher.',
  run: async (auth, input) => {
    type Whose = { kind: 'section' | 'teacher'; id: string; label: string };
    const chosen: Whose[] = [...(input.sectionId ? [{ kind: 'section' as const, id: input.sectionId, label: 'Section' }] : []), ...(input.employeeId ? [{ kind: 'teacher' as const, id: input.employeeId, label: 'Teacher' }] : [])];
    const whose = chosen.length ? chosen : await read<Whose[]>(auth, '/timetable/mine');
    const timetables = await Promise.all(whose.map(async (w) => {
      const d = await read<{ session: Json | null; periods: Json[]; entries: (Json & { subject: Json; section: Json & { class: Json }; employee: Json | null; room: Json | null })[] }>(auth, '/timetable/week', { query: w.kind === 'section' ? { sectionId: w.id } : { employeeId: w.id } });
      const period = new Map(d.periods.map((p) => [p.id, p]));
      const lessons = d.entries.map((e) => ({
        day: DAYS[Number(e.dayOfWeek)], order: `${String(e.dayOfWeek)}${String(period.get(e.periodId)?.startsAt)}`, period: period.get(e.periodId)?.name, ...only(period.get(e.periodId), ['startsAt', 'endsAt']),
        subject: e.subject.name, className: e.section.class.name, sectionName: e.section.name, teacher: e.employee?.fullName ?? null, room: e.room?.name ?? null,
      })).sort((a, b) => a.order.localeCompare(b.order)).map(({ order: _order, ...lesson }) => lesson);
      return { of: w.label, session: d.session?.name ?? null, lessons };
    }));
    return { data: { timetables, ...(timetables.length ? {} : { note: 'This user has no timetable of their own. Ask for a section or a teacher.' }) }, page: '/app/timetable' };
  },
});

const getToday = tool({
  available: () => true,
  schema: () => z.strictObject({}),
  describe: (auth) => (auth.userType === 'platform'
    ? 'Current figures of the platform: schools, users, waiting applications and subscriptions that end soon.'
    : 'What matters to this user today: lessons, notices, each child’s attendance, fees, homework and exams, work waiting for a teacher, and the school’s current figures where the user may see them. Good for "what do I have today" and general questions.'),
  run: async (auth) => ({
    data: auth.userType === 'platform' ? await read(auth, '/platform/dashboard') : { day: await read(auth, '/home'), school: await read(auth, '/reports/overview') },
    page: '/app',
  }),
});

const reportPermission = { academic: 'reports.view', financial: 'reports.financial', administrative: 'reports.administrative' } as const;
type Report = keyof typeof reportPermission;
const reportsFor = (auth: AuthContext) => (Object.keys(reportPermission) as Report[]).filter((r) => auth.can(reportPermission[r]));
const getReport = tool({
  available: (auth) => reportsFor(auth).length > 0,
  schema: (auth) => z.strictObject({ type: z.enum(reportsFor(auth) as [Report, ...Report[]]) }),
  describe: () => 'A school report with exact figures. academic: attendance and exam results by class. financial: billed, collected and owed by class, month and method. administrative: students, staff, admissions, transport and library.',
  run: async (auth, { type }) => ({ data: await read(auth, `/reports/${type}`), page: '/app/reports' }),
});

const getLeaveBalance = tool({
  available: (auth) => auth.can('leave.apply'),
  schema: () => z.strictObject({}),
  describe: () => 'How many days of each leave type the signed-in staff member has left this year.',
  run: async (auth) => {
    const d = await read<{ registered: boolean; types: Json[] }>(auth, '/leave/balance');
    return { data: { hasStaffRecord: d.registered, types: d.types.map((t) => only(t, ['name', 'daysPerYear', 'remaining'])) }, page: '/app/leave' };
  },
});

const tools: Record<string, Tool> = {
  search_records: searchRecords, summarize_records: summarizeRecords, get_student_overview: studentOverview, get_details: getDetails,
  get_timetable: getTimetable, get_today: getToday, get_report: getReport, get_leave_balance: getLeaveBalance,
};

/** Limits are checked when a tool runs. The model does not need to read them, and a local model reads slowly. */
const LIMITS = new Set(['maxLength', 'maxItems', 'minimum', 'maximum', 'additionalProperties', 'format', 'pattern']);
function short(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(short);
  if (!node || typeof node !== 'object') return node;
  const { anyOf, ...rest } = node as Json;
  return Object.fromEntries(Object.entries(anyOf ? rest : (node as Json)).filter(([key, v]) => !LIMITS.has(key) || typeof v === 'object' && key !== 'additionalProperties').map(([key, v]) => [key, short(v)]));
}

/** The tools to offer for this user, in the form every AI service accepts: a name, a description and a JSON schema. */
export const toolsFor = (auth: AuthContext): ToolDefinition[] =>
  Object.entries(tools).filter(([, t]) => t.available(auth)).map(([name, t]) => {
    const { $schema: _dialect, ...inputSchema } = z.toJSONSchema(t.schema(auth), { io: 'input' }) as Json;
    return { name, description: t.describe(auth), inputSchema: short(inputSchema) as Json };
  });

/** Runs one tool for a user. Problems are returned in words the model can act on, and never carry internal details. */
export async function runTool(auth: AuthContext, name: string, input: unknown): Promise<ToolResult> {
  const chosen = Object.hasOwn(tools, name) ? tools[name] : undefined;
  if (!chosen?.available(auth)) return { ok: false, error: { code: 'NOT_AVAILABLE', message: 'This user has no such tool' } };
  try {
    const { data, page } = await chosen.run(auth, chosen.schema(auth).parse(input ?? {}));
    return { ok: true, data, page, checkedAt: new Date().toISOString() };
  } catch (error) {
    if (error instanceof z.ZodError) return { ok: false, error: { code: 'INVALID_INPUT', message: error.issues.map((i) => `${i.path.join('.') || 'input'}: ${i.message}`).join('; ') } };
    if (error instanceof AppError) return { ok: false, error: { code: error.code, message: error.message } };
    // The question's input is left out, because it can hold names.
    logger.error({ err: error, tool: name }, 'An assistant tool failed');
    return { ok: false, error: { code: 'INTERNAL', message: 'The information could not be read. Tell the user it failed, and do not guess.' } };
  }
}
