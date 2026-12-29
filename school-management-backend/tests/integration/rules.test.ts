import { beforeAll, describe, expect, it, vi } from 'vitest';
import { AcademicSession, Announcement, School, SchoolClass, SchoolSubscription, Section, Student, StudentEnrollment, StudentParent, SubscriptionPlan, Parent, User } from '../../src/database/models/index.ts';
import { runAsPlatform, runAsSchool, runInContext } from '../../src/shared/context.ts';
import { testOutbox } from '../../src/shared/mail.ts';
import { today } from '../../src/shared/person.ts';
import { makeSchool, signIn, type TestSchool } from '../helpers/factory.ts';

type Session = Awaited<ReturnType<typeof signIn>>;
let school: TestSchool;
let admin: Session;
let parent: Session;
let student: Session;
let teacher: Session;
let sessionId: string;
let classId: string;
let ids: string[];
const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

beforeAll(async () => {
  school = await makeSchool('Rules');
  [admin, parent, student, teacher] = await Promise.all([signIn(school, ['school_admin']), signIn(school, ['parent'], 'parent'), signIn(school, ['student'], 'student'), signIn(school, ['teacher'])]);
  await runAsSchool(school.id, async () => {
    const session = await AcademicSession.create({ name: 'Now', startsOn: day(-100), endsOn: day(200), isCurrent: true });
    const cls = await SchoolClass.create({ name: 'Class 5', code: 'C5' });
    const section = await Section.create({ classId: cls.id, name: 'A' });
    const people = await Student.bulkCreate(['Ria Rao', 'Dev Das', 'Anu Roy'].map((fullName, i) => ({ firstName: fullName.split(' ')[0]!, fullName, admissionNumber: `R${i}`, admittedOn: day(-90), dateOfBirth: '2015-01-01', ...(i ? {} : { userId: student.user.id }) })));
    await StudentEnrollment.bulkCreate(people.map((p) => ({ studentId: p.id, sessionId: session.id, classId: cls.id, sectionId: section.id, enrolledOn: day(-90) })));
    const guardian = await Parent.create({ name: 'Guardian', phone: '+91 9000000001', userId: parent.user.id });
    await StudentParent.create({ studentId: people[0]!.id, parentId: guardian.id, relation: 'mother', isPrimary: true });
    [sessionId, classId, ids] = [session.id, cls.id, people.map((p) => p.id)];
  });
});

describe('limits on values', () => {
  const route = (v: object) => admin.post('/transport/routes', { name: `R ${Math.random()}`, ...v });
  it.each([
    ['a negative fee', () => route({ monthlyFee: '-1' })],
    ['an amount that is too large', () => route({ monthlyFee: '100000000' })],
    ['a third decimal', () => route({ monthlyFee: '10.005' })],
    ['a time that does not exist', () => route({ morningStart: '25:10' })],
    ['no seats', () => admin.post('/transport/vehicles', { registrationNumber: 'X1', capacity: 0 })],
    ['too many seats', () => admin.post('/transport/vehicles', { registrationNumber: 'X1', capacity: 201 })],
    ['half a seat', () => admin.post('/transport/vehicles', { registrationNumber: 'X1', capacity: 2.5 })],
    ['a phone number with letters', () => admin.post('/transport/drivers', { name: 'D', phone: 'call me', licenseNumber: 'L' })],
    ['a year out of range', () => admin.post('/transport/drivers', { name: 'D', phone: '9000000001', licenseNumber: 'L', licenseExpiresOn: '0202-01-01' })],
    ['a date that does not exist', () => admin.post('/transport/drivers', { name: 'D', phone: '9000000001', licenseNumber: 'L', licenseExpiresOn: '2027-02-30' })],
    ['a book from the future', () => admin.post('/library/books', { title: 'T', author: 'A', publicationYear: new Date().getUTCFullYear() + 2 })],
    ['a wrong ISBN', () => admin.post('/library/books', { title: 'T', author: 'A', isbn: '12345' })],
    ['too many copies', () => admin.post('/library/books', { title: 'T', author: 'A', copies: 51 })],
    ['a short PIN code', () => admin.post('/parents', { name: 'Some Body', phone: '9000000001', postalCode: '1234' })],
    ['a birthday in the future', () => admin.patch(`/students/${ids[0]}`, { dateOfBirth: day(2) })],
    ['staff under 18', () => admin.post('/employees', { firstName: 'Too', phone: '9000000001', joinedOn: day(0), dateOfBirth: day(-17 * 365) })],
    ['a notice that already expired', () => admin.post('/announcements', { title: 'T', body: 'B', expiresOn: day(-2) })],
  ])('refuses %s', async (_name, send) => {
    expect((await send()).status).toBe(400);
  });
  it('accepts a free route and a stop without its own price or times', async () => {
    const free = await route({ monthlyFee: '0.00', morningStart: '', afternoonStart: null });
    expect(free.status).toBe(201);
    const stop = await admin.post('/transport/stops', { routeId: free.body.data.id, name: 'Gate', pickupTime: '', dropTime: '', monthlyFee: '' });
    expect(stop.status).toBe(201);
    expect(stop.body.data).toMatchObject({ pickupTime: null, monthlyFee: null });
  });
});

describe('transport', () => {
  it('keeps seats, stops and riders consistent and bills riders once a month', async () => {
    const vehicle = (await admin.post('/transport/vehicles', { registrationNumber: 'KA-1', capacity: 2 })).body.data;
    const route = (await admin.post('/transport/routes', { name: 'North', vehicleId: vehicle.id, monthlyFee: '1000' })).body.data;
    const other = (await admin.post('/transport/routes', { name: 'South' })).body.data;
    const near = (await admin.post('/transport/stops', { routeId: route.id, name: 'Near', monthlyFee: '750.50' })).body.data;
    const far = (await admin.post('/transport/stops', { routeId: route.id, name: 'Far' })).body.data;
    const assign = (i: number, stopId: string) => admin.post('/transport/assignments', { studentId: ids[i], sessionId, routeId: route.id, stopId, startsOn: day(-90) });
    // Three students ask for two seats at the same moment.
    const answers = await Promise.all([assign(0, near.id), assign(1, far.id), assign(2, far.id)]);
    expect(answers.map((a) => a.status).sort()).toEqual([201, 201, 422]);
    expect((await admin.patch(`/transport/vehicles/${vehicle.id}`, { capacity: 1 })).status).toBe(422);
    const used = answers[0]!.status === 201 ? near : far;
    expect((await admin.patch(`/transport/stops/${used.id}`, { routeId: other.id })).status).toBe(422);

    const month = day(0).slice(0, 7);
    const bill = (v: object = {}) => admin.post('/fees/invoices/transport', { month, dueOn: day(5), ...v });
    expect((await bill({ month: '2026-13' })).status).toBe(400);
    expect((await bill({ dueOn: day(-1) })).status).toBe(422);
    expect((await bill()).body.data).toEqual({ created: 2, skipped: 0 });
    expect((await bill()).body.data).toEqual({ created: 0, skipped: 2 });
    const invoices = (await admin.get('/fees/invoices?pageSize=50')).body.data as { title: string; total: string }[];
    expect(invoices.filter((i) => i.title.startsWith('Transport')).every((i) => ['750.50', '1000.00'].includes(i.total))).toBe(true);
    expect((await teacher.post('/fees/invoices/transport', { month, dueOn: day(5) })).status).toBe(403);
  });
  it('does not show other riders, drivers or licences to families', async () => {
    const [route] = (await admin.get('/transport/routes')).body.data as { id: string }[];
    expect((await parent.get(`/transport/routes/${route!.id}/detail`)).status).toBe(403);
    expect((await parent.get('/transport/drivers')).status).toBe(403);
  });
});

describe('library', () => {
  it('returns a book without a fine, corrects copies and hides borrowers from students', async () => {
    const book = (await admin.post('/library/books', { title: 'Atlas', author: 'Maps', copies: 2, isbn: '978-81-7709-187-8' })).body.data;
    const copy = (await admin.get(`/library/books/${book.id}`)).body.data.copies[0];
    const issue = (v: object) => admin.post('/library/issues', { copyId: copy.id, borrowerType: 'student', borrowerId: ids[1], dueOn: day(7), ...v });
    expect((await issue({ dueOn: day(-1) })).status).toBe(400);
    expect((await issue({ dueOn: day(400) })).status).toBe(400);
    const issued = await issue({});
    expect(issued.status).toBe(201);
    const seen = await student.get(`/library/books/${book.id}`);
    expect(seen.status).toBe(200);
    expect(seen.text).not.toContain('Dev Das');
    const back = (v: object) => admin.post(`/library/issues/${issued.body.data.id}/return`, v);
    expect((await back({ returnedOn: day(1) })).status).toBe(400);
    expect((await back({ fineAmount: '0.00', finePaid: true })).status).toBe(400);
    expect((await back({ fineAmount: '0.00' })).status).toBe(200);
    expect((await admin.patch(`/library/copies/${copy.id}`, { status: 'lost' })).status).toBe(200);
    // Only the title is sent, so nothing else may change.
    await admin.patch(`/library/books/${book.id}`, { isActive: false });
    const edited = await admin.patch(`/library/books/${book.id}`, { title: 'World Atlas' });
    expect(edited.body.data).toMatchObject({ title: 'World Atlas', isActive: false, totalCopies: 1, isbn: '978-81-7709-187-8' });
    const people = await admin.get('/library/borrowers?type=student&search=dev&pageSize=5');
    expect(people.body.data).toEqual([{ id: ids[1], name: 'Dev Das', code: 'R1' }]);
  });
});

describe('announcements', () => {
  const send = (v: object) => admin.post('/announcements', { title: 'Notice', body: 'Text', ...v });
  it('reaches single people and sends email when asked', async () => {
    const made = await send({ title: 'Only you', targetAll: false, sendEmail: true, publish: true, targets: [{ targetType: 'user', targetId: parent.user.id }] });
    expect(made.status).toBe(201);
    expect(made.body.data.targets).toEqual([expect.objectContaining({ targetType: 'user', label: parent.user.name })]);
    expect((await parent.get(`/announcements/${made.body.data.id}`)).body.data.targets).toBeUndefined();
    expect((await student.get(`/announcements/${made.body.data.id}`)).status).toBe(404);
    await vi.waitFor(() => expect(testOutbox.filter((m) => m.subject === 'Only you').map((m) => m.to)).toEqual([parent.user.email]));
  });
  it('keeps the audience of a draft when it is published or edited', async () => {
    const draft = await send({ title: 'Class only', targetAll: false, targets: [{ targetType: 'class', targetId: classId }] });
    const { id } = draft.body.data;
    expect((await admin.patch(`/announcements/${id}`, { title: 'Class five only' })).body.data).toMatchObject({ targetAll: false, targets: [{ targetId: classId }] });
    await admin.post(`/announcements/${id}/publish`);
    expect((await student.get(`/announcements/${id}`)).status).toBe(200);
    expect((await teacher.get(`/announcements/${id}`)).status).toBe(404);
    expect((await admin.patch(`/announcements/${id}`, { targetAll: true })).status).toBe(422);
    expect((await admin.delete(`/announcements/${id}`)).status).toBe(200);
    expect(await runAsSchool(school.id, () => Announcement.findByPk(id))).toBeNull();
  });
  it('refuses recipients of another school', async () => {
    const other = await makeSchool('Other');
    const stranger = await signIn(other, ['teacher']);
    expect((await send({ targetAll: false, targets: [{ targetType: 'user', targetId: stranger.user.id }] })).status).toBe(404);
    expect((await admin.get('/announcements/recipients?search=' + encodeURIComponent(stranger.user.email))).body.data).toEqual([]);
  });
});

describe('home and reports', () => {
  it('gives each person their own day', async () => {
    const family = (await parent.get('/home')).body.data;
    expect(family.children).toHaveLength(1);
    expect(family.children[0]).toMatchObject({ name: 'Ria Rao', section: 'Class 5 – A', homework: [], fees: { overdue: '0.00' } });
    expect((await admin.get('/home')).body.data.children).toBeNull();
    expect((await teacher.get('/home')).status).toBe(200);
  });
  it.each([['csv', 'text/csv'], ['xlsx', 'spreadsheetml'], ['pdf', 'application/pdf']])('exports every report as %s', async (format, type) => {
    for (const report of ['academic', 'financial', 'administrative']) {
      const res = await admin.get(`/reports/export?type=${report}&format=${format}`);
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toContain(type);
    }
    expect((await parent.get(`/reports/export?type=academic&format=${format}`)).status).toBe(403);
  });
});

describe('time zone and subscription', () => {
  it('uses the date at the school', () => {
    vi.useFakeTimers({ now: new Date('2026-06-01T20:00:00Z'), toFake: ['Date'] });
    const at = (timezone?: string) => runInContext({ schoolId: null, platform: true, userId: null, ip: null, requestId: null, timezone }, today);
    expect([at('Asia/Kolkata'), at('UTC'), at()]).toEqual(['2026-06-02', '2026-06-01', '2026-06-01']);
    vi.useRealTimers();
  });
  it('lets a school read but not change records after its subscription ends', async () => {
    const late = await makeSchool('Late');
    const boss = await signIn(late, ['school_admin']);
    const plan = (await SubscriptionPlan.findOne())!;
    const agreement = await runAsSchool(late.id, () => SchoolSubscription.create({ planId: plan.id, price: '1.00', status: 'active', startsOn: day(-30), endsOn: day(0) }));
    const change = () => boss.post('/academics/departments', { name: `D ${Math.random()}` });
    expect((await change()).status).toBe(201);
    await runAsSchool(late.id, () => agreement.update({ endsOn: day(-1) }));
    const refused = await change();
    expect([refused.status, refused.body.error.code]).toEqual([403, 'SUBSCRIPTION_ENDED']);
    expect((await boss.get('/academics/departments')).status).toBe(200);
    expect((await boss.get('/auth/me')).body.data.school.subscription).toMatchObject({ ended: true, daysLeft: -1 });
    expect((await admin.post('/academics/departments', { name: 'Other school' })).status).toBe(201);
    expect(await runAsPlatform(() => User.count({ where: { schoolId: late.id } }))).toBe(1);
    expect(await School.count({ where: { id: late.id, status: 'active' } })).toBe(1);
  });
});
