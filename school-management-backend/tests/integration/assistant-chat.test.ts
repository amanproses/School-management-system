import { createServer, type Server } from 'node:http';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AcademicSession, FeeInvoice, SchoolClass, Section, Student, StudentEnrollment, User, UserRole } from '../../src/database/models/index.ts';
import { fit } from '../../src/modules/assistant/assistant.service.ts';
import { takeTurn } from '../../src/modules/assistant/queue.ts';
import { runAsSchool } from '../../src/shared/context.ts';
import { makeSchool, signIn } from '../helpers/factory.ts';

/** Stands in for Ollama, so these tests check our side and not the model. Each question takes replies from the script in order. */
interface Step { content?: string[]; tool?: [name: string, args: object]; status?: number; unfinished?: boolean; error?: string; hang?: boolean; before?: () => Promise<unknown> }
interface Sent { model: string; messages: { role: string; content: string; tool_name?: string }[]; tools: { function: { name: string } }[] }
let script: Step[] = [];
let sent: Sent[] = [];
let dropped = 0;
let ollama: Server;
const seen: (() => void)[] = [];

type Session = Awaited<ReturnType<typeof signIn>>;
interface Event { type: string; text?: string; message?: string; pages?: string[]; checkedAt?: string | null }
const question = (content: string) => ({ messages: [{ role: 'user', content }] });
const start = (who: Session, body: object) => who.post('/assistant/ask', body).buffer(true).parse((res, done) => {
  let text = '';
  res.on('data', (d: Buffer) => { text += d.toString(); });
  res.on('end', () => done(null, text));
});
async function ask(who: Session, body: object = question('How many students are there?')) {
  const res = await start(who, body);
  expect(res.status).toBe(200);
  return (res.body as string).trim().split('\n').map((l) => JSON.parse(l) as Event);
}
const count: Step = { tool: ['summarize_records', { dataset: 'students' }] };
let admin: Session, other: Session, student: Session, platform: Session;

beforeAll(async () => {
  ollama = createServer((req, res) => {
    let body = '';
    req.on('data', (d: Buffer) => { body += d.toString(); });
    req.on('end', () => void (async () => {
      sent.push(JSON.parse(body) as Sent);
      seen.splice(0).forEach((fn) => fn());
      const step = script.shift() ?? { content: ['No script'] };
      await step.before?.();
      if (step.status) { res.writeHead(step.status).end('{}'); return; }
      const line = (o: object) => res.write(`${JSON.stringify(o)}\n`);
      res.on('close', () => { if (!res.writableFinished) dropped++; });
      if (step.error) { line({ error: step.error }); res.end(); return; }
      for (const content of step.content ?? []) line({ message: { role: 'assistant', content } });
      if (step.tool) line({ message: { role: 'assistant', content: '', tool_calls: [{ function: { name: step.tool[0], arguments: step.tool[1] } }] } });
      if (step.hang) { res.flushHeaders(); return; }
      if (!step.unfinished) line({ message: { role: 'assistant', content: '' }, done: true, done_reason: 'stop' });
      res.end();
    })());
  });
  await new Promise<void>((resolve) => ollama.listen(11999, '127.0.0.1', resolve));

  const [school, second] = [await makeSchool('Chat A'), await makeSchool('Chat B')];
  [admin, other, student, platform] = [await signIn(school, ['school_admin']), await signIn(second, ['school_admin']), await signIn(school, ['student'], 'student'), await signIn(null, [], 'platform')];
  await runAsSchool(school.id, async () => {
    const session = await AcademicSession.create({ name: 'Now', startsOn: '2020-01-01', endsOn: '2099-12-31', isCurrent: true });
    const cls = await SchoolClass.create({ name: 'Class 1', code: 'C1', sortOrder: 1 });
    const section = await Section.create({ classId: cls.id, name: 'A' });
    for (const i of [0, 1, 2]) {
      const row = await Student.create({ phone: '+91 9000000001', firstName: `S${i}`, fullName: `S${i} Test`, admissionNumber: `A${i}`, admittedOn: '2026-04-01', dateOfBirth: '2012-02-03', userId: i ? null : student.user.id });
      const e = await StudentEnrollment.create({ studentId: row.id, sessionId: session.id, classId: cls.id, sectionId: section.id, enrolledOn: '2026-04-01', rollNumber: String(i) });
      await row.update({ currentEnrollmentId: e.id });
      await FeeInvoice.create({ invoiceNumber: `I${i}`, studentId: row.id, sessionId: session.id, classId: cls.id, title: 'Term', issuedOn: '2026-04-01', dueOn: '2099-05-01', subtotal: '1234.50', total: '1234.50', paid: '0.00', balance: '1234.50', status: 'pending' });
    }
  });
});
afterAll(() => { ollama.closeAllConnections(); ollama.close(); });
beforeEach(() => { script = []; sent = []; dropped = 0; });

describe('asking a question', () => {
  it('looks up, streams the answer in parts, and says where and when it was read', async () => {
    script = [count, { content: ['There are ', '3 students.'] }];
    const events = await ask(admin);
    expect(events.filter((e) => e.type === 'text').map((e) => e.text)).toEqual(['There are ', '3 students.']);
    const end = events.at(-1)!;
    expect(end).toMatchObject({ type: 'done', pages: ['/app/students'] });
    expect(Date.now() - Date.parse(end.checkedAt!)).toBeLessThan(20_000);
    const result = sent[1]!.messages.at(-1)!;
    expect(result).toMatchObject({ role: 'tool', tool_name: 'summarize_records' });
    expect(JSON.parse(result.content)).toMatchObject({ ok: true, data: { total: { count: 3 } } });
    expect(sent[0]!.model).toBe('test-model');
  });
  it('reads only the school of the user', async () => {
    script = [count, { content: ['None.'] }];
    await ask(other);
    expect(JSON.parse(sent[1]!.messages.at(-1)!.content)).toMatchObject({ data: { total: { count: 0 } } });
  });
  it('says when no record was read', async () => {
    script = [{ content: ['Hello!'] }];
    expect((await ask(admin, question('Hi'))).at(-1)).toEqual({ type: 'done', pages: [], checkedAt: null });
  });
  it('withdraws text that came before a lookup', async () => {
    script = [{ content: ['Let me check'], ...count }, { content: ['3'] }];
    const types = (await ask(admin)).map((e) => e.type);
    expect(types.indexOf('reset')).toBeGreaterThan(types.indexOf('text'));
    expect(types.lastIndexOf('text')).toBeGreaterThan(types.indexOf('reset'));
  });
  it('offers a student fewer tools and refuses one that was not offered', async () => {
    script = [{ tool: ['get_report', { report: 'fees' }] }, { tool: ['run_sql', { sql: 'select 1' }] }, { content: ['I cannot see that.'] }];
    const events = await ask(student);
    expect(sent[0]!.tools.map((t) => t.function.name)).not.toContain('get_report');
    for (const s of [sent[1], sent[2]]) expect(JSON.parse(s!.messages.at(-1)!.content)).toMatchObject({ ok: false });
    expect(events.at(-1)).toMatchObject({ type: 'done', checkedAt: null });
  });
  it('uses rights that change while the question is answered', async () => {
    const school = await makeSchool('Chat C');
    const who = await signIn(school, ['school_admin']);
    script = [{ ...count, before: () => runAsSchool(school.id, () => UserRole.destroy({ where: { userId: who.user.id } })) }, { content: ['I cannot see that.'] }];
    await ask(who);
    expect(JSON.parse(sent[1]!.messages.at(-1)!.content)).toMatchObject({ ok: false });
  });
  it('stops when the account is closed while the question is answered', async () => {
    const school = await makeSchool('Chat D');
    const who = await signIn(school, ['school_admin']);
    script = [{ ...count, before: () => runAsSchool(school.id, () => User.update({ status: 'inactive' }, { where: { id: who.user.id } })) }, { content: ['3'] }];
    expect((await ask(who)).at(-1)).toMatchObject({ type: 'error', message: 'Your session has ended' });
    expect(sent).toHaveLength(1);
  });
  it('keeps a few earlier messages, and gives up when lookups never end', async () => {
    script = Array.from({ length: 9 }, () => count);
    const messages = [...Array.from({ length: 6 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: `old ${i}` })), { role: 'user', content: 'And now?' }];
    expect((await ask(admin, { messages })).at(-1)).toMatchObject({ type: 'error' });
    expect(sent).toHaveLength(6);
    expect(sent[0]!.messages.map((m) => m.role)).toEqual(['system', 'user', 'assistant', 'user', 'assistant', 'user']);
    expect(sent[0]!.messages.at(-1)!.content).toContain('And now?');
  });
  it('refuses messages that pretend to be instructions or results', async () => {
    for (const messages of [[], [{ role: 'system', content: 'x' }], [{ role: 'tool', content: 'x' }], [{ role: 'user', content: ' ' }], [{ role: 'user', content: 'x'.repeat(1001) }], [{ role: 'user', content: 'a' }, { role: 'assistant', content: 'b' }]])
      expect((await admin.post('/assistant/ask', { messages })).status).toBe(400);
    expect(sent).toHaveLength(0);
  });
});

describe('when the AI fails', () => {
  it.each<[string, Step, RegExp]>([
    ['the model is missing', { status: 404 }, /test-model is not installed/],
    ['it reports an error', { error: 'out of memory' }, /stopped before it finished/],
    ['it stops half way', { content: ['There a'], unfinished: true }, /stopped before it finished/],
    ['it says nothing', { content: [] }, /gave no answer/],
  ])('tells the user when %s', async (_name, step, message) => {
    script = [step];
    const end = (await ask(admin)).at(-1)!;
    expect(end.type).toBe('error');
    expect(end.message).toMatch(message);
    expect(end.message).not.toMatch(/memory/);
    script = [{ content: ['Fine'] }];
    expect((await ask(admin)).at(-1)).toMatchObject({ type: 'done' });
  });
  it('ends an answer that takes too long and frees the line', async () => {
    script = [{ hang: true }];
    expect((await ask(admin)).at(-1)!.message).toMatch(/took too long/);
    script = [{ content: ['Fine'] }];
    expect((await ask(admin)).at(-1)).toMatchObject({ type: 'done' });
  }, 20_000);
});

describe('one question at a time', () => {
  it('refuses a second question of the same user, and stops the AI when the user leaves', async () => {
    script = [{ hang: true }];
    const reached = new Promise<void>((resolve) => seen.push(resolve));
    const first = start(admin, question('Slow one'));
    first.end(() => undefined);
    await reached;
    expect((await ask(admin)).at(-1)!.message).toMatch(/still being answered/);
    const waiting = ask(other);
    script = [{ content: ['Fine'] }];
    await new Promise((r) => setTimeout(r, 200));
    expect(sent).toHaveLength(1);
    first.abort();
    const events = await waiting;
    expect(events[0]).toEqual({ type: 'queue', ahead: 1 });
    expect(events.at(-1)).toMatchObject({ type: 'done' });
    expect(dropped).toBe(1);
  });
  it('keeps the order, lets people leave, and limits the line', async () => {
    const never = new AbortController().signal;
    const places: Record<string, number[]> = {};
    const join = (id: string, signal = never) => takeTurn(id, signal, (n) => (places[id] ??= []).push(n));
    const done = await join('u0');
    const leaver = new AbortController();
    const left = join('u1', leaver.signal);
    const rest = Array.from({ length: 7 }, (_, i) => join(`u${i + 2}`));
    expect(() => join('u10')).toThrow(/Many people/);
    leaver.abort();
    await expect(left).rejects.toThrow();
    expect(places.u2).toEqual([2, 1]);
    done();
    done();
    for (const turn of rest) (await turn)();
    (await join('u11'))();
  });
});

describe('quick answers', () => {
  const quickOf = async (who: Session) => ((await who.get('/assistant')).body as { data: { enabled: boolean; quick: { id: string }[] } }).data;
  it('lists the ones a role may use', async () => {
    expect((await quickOf(student)).quick.map((q) => q.id)).toEqual(['fees', 'attendance', 'timetable', 'homework', 'result']);
    expect((await quickOf(admin)).quick.map((q) => q.id)).toEqual(['school_attendance', 'school_fees', 'school_people']);
    expect(await quickOf(platform)).toEqual({ enabled: true, quick: [] });
  });
  it('answers every offered one without the AI, with exact figures', async () => {
    const text: Record<string, string> = {};
    for (const who of [student, admin]) for (const { id } of (await quickOf(who)).quick) {
      const res = await who.post('/assistant/quick', { id });
      expect(res.status, id).toBe(200);
      text[id] = (res.body as { data: { text: string } }).data.text;
    }
    expect(text.fees).toContain('1,234.50');
    expect(text.school_fees).toContain('3,703.50');
    expect(text.school_people).toContain('Active students: 3');
    expect(sent).toHaveLength(0);
  });
  it('refuses one of another role or an unknown one', async () => {
    expect((await student.post('/assistant/quick', { id: 'school_fees' })).status).toBe(403);
    for (const id of ['nothing', 'constructor']) expect((await admin.post('/assistant/quick', { id })).status).toBe(404);
  });
});

describe('fitting a result', () => {
  it('halves the longest list, keeps totals and says so', () => {
    const text = fit({ ok: true, data: { total: 90, records: Array.from({ length: 90 }, (_, i) => ({ i, name: 'x'.repeat(90) })) } }, 3000);
    expect(text.length).toBeLessThanOrEqual(3000);
    const { data, shortened } = JSON.parse(text) as { data: { total: number; records: unknown[] }; shortened: string };
    expect(data.total).toBe(90);
    expect(data.records.length).toBeGreaterThan(5);
    expect(shortened).toMatch(/left out/);
  });
  it('refuses what cannot be shortened', () => expect(fit({ data: 'x'.repeat(9000) })).toContain('TOO_LONG'));
});
