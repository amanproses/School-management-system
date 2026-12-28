import { beforeAll, describe, expect, it } from 'vitest';
import { AuditLog, Employee, EmployeeAttendance, SchoolSubscription, Student, StudentEnrollment, StudentParent, SubscriptionPlan, User } from '../../src/database/models/index.ts';
import { runAsPlatform, runAsSchool } from '../../src/shared/context.ts';
import { today } from '../../src/shared/person.ts';
import { testOutbox } from '../../src/shared/mail.ts';
import { Client, makeSchool, PASSWORD, signIn, unique, type TestSchool } from '../helpers/factory.ts';

type Session = Awaited<ReturnType<typeof signIn>>;
type Created = Record<string, string> & { id: string };
let school: TestSchool;
let admin: Session;
let year1: Created, year2: Created, c1: Created, c2: Created, a: Created, b: Created, c2a: Created, maths: Created, art: Created;
const phone = '+91 9000000001';
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const ok = async (request: PromiseLike<{ status: number; body: { data: unknown; error?: unknown } }>) => {
  const res = await request;
  expect([res.status < 300, res.body.error]).toEqual([true, undefined]);
  return res.body.data as Created;
};
const studentBody = (over: object = {}) => ({
  firstName: unique('Child'), lastName: 'Demo', sessionId: year1.id, sectionId: a.id, guardian: { relation: 'mother', parent: { name: 'Demo Mother', phone } }, ...over,
});
const addStudent = (over: object = {}) => ok(admin.post('/students', studentBody(over)));
const addTeacher = (over: object = {}) => ok(admin.post('/employees', { firstName: unique('Teacher'), phone, joinedOn: '2024-04-01', isTeacher: true, ...over }));
const upload = async (who: Session, category: string) => (await who.raw('post', `/files?category=${category}`).set('X-CSRF-Token', (who as unknown as { csrf: string }).csrf).attach('file', png, 'a.png')).body.data.id as string;
async function activate(email: string) {
  const token = /token=([\w-]+)/.exec(testOutbox.filter((m) => m.to === email).at(-1)!.text)![1];
  expect((await new Client().post('/auth/activate', { token, password: PASSWORD })).status).toBe(200);
  const client = new Client();
  expect((await client.login(email)).status).toBe(200);
  return client as Session;
}

beforeAll(async () => {
  school = await makeSchool();
  admin = await signIn(school, ['school_admin']);
  const add = (path: string, body: object) => ok(admin.post(`/academics/${path}`, body));
  year1 = await add('sessions', { name: '2026-27', startsOn: '2026-04-01', endsOn: '2027-03-31' });
  year2 = await add('sessions', { name: '2027-28', startsOn: '2027-04-01', endsOn: '2028-03-31' });
  await ok(admin.put(`/academics/sessions/${year1.id}/current`));
  c1 = await add('classes', { name: 'Class 1', code: 'c1', sortOrder: 1 });
  c2 = await add('classes', { name: 'Class 2', code: 'c2', sortOrder: 2 });
  a = await add('sections', { classId: c1.id, name: 'A' });
  b = await add('sections', { classId: c1.id, name: 'B', capacity: 2 });
  c2a = await add('sections', { classId: c2.id, name: 'A' });
  maths = await add('subjects', { name: 'Maths', code: 'm' });
  art = await add('subjects', { name: 'Art', code: 'art' });
  await ok(admin.put(`/academics/classes/${c1.id}/subjects`, { subjects: [{ subjectId: maths.id }] }));
});

describe('admission to active student', () => {
  it('goes from enquiry to an enrolled student whose parent can sign in', async () => {
    const desk = await signIn(school, ['receptionist']);
    const application = await ok(desk.post('/admissions', { firstName: 'Asha', lastName: 'Demo', sessionId: year1.id, classId: c1.id, guardianName: 'Demo Parent', guardianRelation: 'father', guardianPhone: phone }));
    const renamed = await ok(desk.patch(`/admissions/${application.id}`, { city: 'Nashik' }));
    expect([renamed.city, renamed.lastName]).toEqual(['Nashik', 'Demo']);
    const to = (who: Session, status: string, note?: string) => who.post(`/admissions/${application.id}/status`, { status, note });
    expect((await to(desk, 'approved')).status).toBe(403);
    expect((await to(admin, 'approved')).status).toBe(422);
    await ok(desk.post(`/admissions/${application.id}/documents`, { name: 'Birth certificate', fileId: await upload(desk, 'student_document') }));
    await ok(to(desk, 'applied'));
    await ok(to(desk, 'under_review'));
    expect((await admin.post(`/admissions/${application.id}/enrol`, { sectionId: a.id })).status).toBe(422);
    await ok(to(admin, 'approved'));
    expect((await desk.post(`/admissions/${application.id}/enrol`, { sectionId: a.id })).status).toBe(403);
    expect((await admin.post(`/admissions/${application.id}/enrol`, { sectionId: c2a.id })).status).toBe(422);
    const both = await Promise.all([1, 2].map(() => admin.post(`/admissions/${application.id}/enrol`, { sectionId: a.id, rollNumber: '1' })));
    expect(both.map((x) => x.status).sort()).toEqual([201, 422]);
    const id = both.find((x) => x.status === 201)!.body.data.id as string;
    const profile = await admin.get(`/students/${id}`);
    expect(profile.body.data).toMatchObject({ fullName: 'Asha Demo', status: 'active', documents: [{ name: 'Birth certificate' }], parents: [{ relation: 'father', isPrimary: true }], enrollments: [{ rollNumber: '1', class: { name: 'Class 1' } }] });

    const email = `${unique('parent')}@example.test`;
    await ok(admin.post(`/parents/${profile.body.data.parents[0].parentId}/account`, { email }));
    const parent = await activate(email);
    const stranger = await addStudent();
    expect((await parent.get('/students')).body.data.map((s: Created) => s.id)).toEqual([id]);
    expect((await parent.get(`/students/${stranger.id}`)).status).toBe(404);
    expect((await parent.patch(`/students/${id}`, { firstName: 'X' })).status).toBe(403);
    expect((await parent.get(`/files/${profile.body.data.documents[0].fileId}`)).status).toBe(200);
  });
});

describe('students', () => {
  it('gives every student a different number, even in parallel', async () => {
    const created = await Promise.all(Array.from({ length: 6 }, () => addStudent()));
    expect(new Set(created.map((s) => s.admissionNumber)).size).toBe(6);
    expect((await admin.post('/students', studentBody({ admissionNumber: created[0]!.admissionNumber }))).status).toBe(409);
  });
  it('never overfills a section or repeats a roll number', async () => {
    const results = await Promise.all(['1', '2', '3', '4'].map((rollNumber) => admin.post('/students', studentBody({ sectionId: b.id, rollNumber }))));
    expect(results.map((x) => x.status).sort()).toEqual([201, 201, 422, 422]);
    const one = await addStudent({ rollNumber: 'R9' });
    expect((await admin.post('/students', studentBody({ rollNumber: 'R9' }))).status).toBe(409);
    expect((await admin.put(`/students/${one.id}/section`, { sectionId: b.id })).status).toBe(422);
    expect((await admin.put(`/students/${one.id}/section`, { sectionId: a.id, rollNumber: 'R10' })).status).toBe(200);
  });
  it('leaves nothing behind when registration fails', async () => {
    const before = await runAsSchool(school.id, () => Student.count());
    expect((await admin.post('/students', studentBody({ guardian: { relation: 'mother', parentId: crypto.randomUUID() } }))).status).toBe(404);
    expect(await runAsSchool(school.id, () => Student.count())).toBe(before);
  });
  it('changes only what was sent and records it', async () => {
    const s = await addStudent({ city: 'Pune', medicalNotes: 'Asthma' });
    expect((await admin.patch(`/students/${s.id}`, { lastName: 'Changed' })).body.data).toMatchObject({ city: 'Pune', medicalNotes: 'Asthma', lastName: 'Changed' });
    const log = (await admin.get(`/students/${s.id}/activity`)).body.data;
    expect(log[0]).toMatchObject({ action: 'student.update', before: { lastName: 'Demo' }, after: { lastName: 'Changed' } });
    expect(Object.keys(log[0].after)).not.toContain('city');
  });
  it('filters by class through the grid', async () => {
    const s = await addStudent({ sectionId: c2a.id });
    const filter = JSON.stringify({ op: 'and', conditions: [{ field: 'className', operator: 'equals', value: 'Class 2' }] });
    expect((await admin.get(`/students?filter=${encodeURIComponent(filter)}`)).body.data.map((x: Created) => x.id)).toEqual([s.id]);
  });
  it('shares one parent between brothers and sisters and always keeps one', async () => {
    const first = await addStudent();
    const link = (await admin.get(`/students/${first.id}`)).body.data.parents[0];
    const second = await addStudent({ guardian: { relation: 'mother', parentId: link.parentId } });
    expect((await admin.get(`/parents/${link.parentId}`)).body.data.children).toHaveLength(2);
    expect((await admin.delete(`/parents/links/${link.id}`)).status).toBe(422);
    const father = await ok(admin.post('/parents', { name: 'Demo Father', phone }));
    await ok(admin.post(`/parents/${father.id}/children`, { studentId: first.id, relation: 'father' }));
    await ok(admin.delete(`/parents/links/${link.id}`));
    expect(await runAsSchool(school.id, () => StudentParent.findAll({ where: { studentId: first.id } }))).toMatchObject([{ parentId: father.id, isPrimary: true }]);
    expect(second.id).toBeTruthy();
  });
  it('does not let one user attach a file another user uploaded', async () => {
    const desk = await signIn(school, ['receptionist']);
    const fileId = await upload(admin, 'student_document');
    const s = await addStudent();
    expect((await desk.post(`/students/${s.id}/documents`, { name: 'Stolen', fileId })).status).toBe(404);
  });
  it('closes the account of a student who leaves, and archives only after that', async () => {
    const s = await addStudent();
    const email = `${unique('student')}@example.test`;
    await ok(admin.post(`/students/${s.id}/account`, { email }));
    const pupil = await activate(email);
    expect((await pupil.get('/students')).body.data).toHaveLength(1);
    expect((await admin.delete(`/students/${s.id}`)).status).toBe(422);
    expect((await admin.post(`/students/${s.id}/leave`, { status: 'withdrawn' })).status).toBe(400);
    await ok(admin.post(`/students/${s.id}/leave`, { status: 'withdrawn', reason: 'Moved to another city' }));
    expect((await pupil.get('/students')).status).toBe(401);
    await ok(admin.delete(`/students/${s.id}`));
    expect((await admin.get(`/students/${s.id}`)).status).toBe(404);
  });
});

describe('promotion', () => {
  it('keeps history and moves everyone or no one', async () => {
    const [up, stay, done] = [await addStudent(), await addStudent(), await addStudent()];
    const body = (students: object[]) => ({ fromSessionId: year1.id, toSessionId: year2.id, students });
    const rows = [{ studentId: up.id, action: 'promote', sectionId: c2a.id }, { studentId: stay.id, action: 'repeat', sectionId: a.id }, { studentId: done.id, action: 'graduate' }];
    const wrong = await admin.post('/students/promotion', body([rows[0]!, { ...rows[1], sectionId: c2a.id }]));
    expect(wrong.status).toBe(422);
    expect(await runAsSchool(school.id, () => StudentEnrollment.count({ where: { studentId: up.id } }))).toBe(1);
    await ok(admin.post('/students/promotion', body(rows)));
    expect((await admin.get(`/students/${up.id}`)).body.data.enrollments.map((e: { status: string; class: { name: string } }) => [e.class.name, e.status])).toEqual([['Class 2', 'active'], ['Class 1', 'promoted']]);
    expect((await admin.get(`/students/${done.id}`)).body.data).toMatchObject({ status: 'graduated', enrollments: [{ status: 'graduated' }] });
    expect((await admin.post('/students/promotion', body([rows[0]!]))).status).toBe(422);
  });
});

describe('teachers and staff', () => {
  it('registers a teacher who then sees only assigned students', async () => {
    const email = `${unique('teacher')}@example.test`;
    const t = await addTeacher({ account: { email, roleIds: [school.roles.get('teacher')!.id] } });
    const teacher = await activate(email);
    const mine = await addStudent();
    const other = await addStudent({ sectionId: c2a.id });
    expect((await teacher.get('/students')).body.data).toEqual([]);
    const assignment = { sessionId: year1.id, sectionId: a.id, employeeId: t.id };
    expect((await admin.post('/employees/assignments', { ...assignment, subjectId: art.id })).status).toBe(422);
    const row = await ok(admin.post('/employees/assignments', { ...assignment, subjectId: maths.id }));
    expect((await admin.post('/employees/assignments', { ...assignment, subjectId: maths.id, employeeId: (await addTeacher()).id })).status).toBe(409);
    expect((await teacher.get(`/students/${mine.id}`)).body.data.parents).toEqual([]);
    expect((await teacher.get(`/students/${other.id}`)).status).toBe(404);
    expect((await admin.post(`/employees/${t.id}/left`, {})).status).toBe(422);
    await ok(admin.patch(`/employees/assignments/${row.id}`, { employeeId: (await addTeacher()).id }));
    expect((await teacher.get(`/students/${mine.id}`)).status).toBe(404);
  });
  it('allows one class teacher for each section', async () => {
    const body = async () => ({ sessionId: year1.id, sectionId: c2a.id, employeeId: (await addTeacher()).id });
    const results = await Promise.all([body(), body()].map(async (x) => admin.post('/employees/assignments', await x)));
    expect(results.map((x) => x.status).sort()).toEqual([201, 409]);
  });
  it('shows salary only to those allowed and keeps it out of the audit log', async () => {
    const t = await addTeacher({ salary: '45000' });
    await ok(admin.patch(`/employees/${t.id}`, { salary: '47123.50' }));
    expect((await admin.get(`/employees/${t.id}`)).body.data.salary).toBe('47123.50');
    const vice = await signIn(school, ['vice_principal']);
    expect((await vice.get(`/employees/${t.id}`)).body.data).not.toHaveProperty('salary');
    expect((await vice.get('/employees')).body.data[0]).not.toHaveProperty('salary');
    expect((await vice.patch(`/employees/${t.id}`, { salary: '1' })).status).toBe(403);
    const logs = await runAsSchool(school.id, () => AuditLog.findAll({ where: { entityId: t.id } }));
    expect(JSON.stringify(logs)).not.toMatch(/47123|45000/);
    expect(logs.some((l) => l.after?.salary === '[changed]')).toBe(true);
  });
  it('lets HR close a teacher account but not an administrator account', async () => {
    const hr = await signIn(school, ['hr_staff']);
    const make = async (role: string) => {
      const person = await signIn(school, [role]);
      const row = await addTeacher();
      await runAsSchool(school.id, () => Employee.update({ userId: person.user.id }, { where: { id: row.id } }));
      return { person, row };
    };
    const [teacher, boss] = [await make('teacher'), await make('school_admin')];
    await ok(hr.post(`/employees/${teacher.row.id}/left`, {}));
    expect((await teacher.person.get('/auth/me')).status).toBe(401);
    expect((await hr.post(`/employees/${boss.row.id}/left`, {})).status).toBe(403);
    expect(await runAsSchool(school.id, () => User.findByPk(boss.person.user.id))).toMatchObject({ status: 'active' });
  });
  it('marks staff attendance once a day and records corrections', async () => {
    const t = await addTeacher();
    const mark = (status: string, date = today()) => admin.put('/employees/attendance/day', { date, entries: [{ employeeId: t.id, status, checkIn: '09:00' }] });
    const results = await Promise.all([mark('present'), mark('present')]);
    expect(results.map((x) => x.status)).toEqual([200, 200]);
    await ok(mark('late'));
    expect(await runAsSchool(school.id, () => EmployeeAttendance.findAll({ where: { employeeId: t.id } }))).toMatchObject([{ status: 'late', checkIn: '09:00:00' }]);
    expect(await runAsSchool(school.id, () => AuditLog.count({ where: { action: 'employee_attendance.change', entityId: t.id } }))).toBe(1);
    expect((await mark('present', '2099-01-01')).status).toBe(400);
  });
  it('takes a leave request through review into attendance', async () => {
    const type = await ok(admin.post('/leave/types', { name: 'Casual', daysPerYear: 3 }));
    const teacher = await signIn(school, ['teacher']);
    const ask = (startsOn: string, endsOn: string) => teacher.post('/leave', { leaveTypeId: type.id, startsOn, endsOn, reason: 'Family event' });
    expect((await ask('2026-06-01', '2026-06-02')).status).toBe(404);
    const row = await addTeacher();
    await runAsSchool(school.id, () => Employee.update({ userId: teacher.user.id }, { where: { id: row.id } }));
    const request = await ok(ask('2026-06-01', '2026-06-02'));
    expect((await ask('2026-06-02', '2026-06-03')).status).toBe(409);
    expect((await ask('2026-07-01', '2026-07-02')).body.error.message).toContain('1 days of Casual left');
    expect((await teacher.post(`/leave/${request.id}/review`, { status: 'approved' })).status).toBe(403);
    await ok(admin.post(`/leave/${request.id}/review`, { status: 'approved' }));
    expect((await admin.post(`/leave/${request.id}/review`, { status: 'rejected', note: 'Late' })).status).toBe(422);
    expect(await runAsSchool(school.id, () => EmployeeAttendance.count({ where: { employeeId: row.id, status: 'leave' } }))).toBe(2);
    expect((await (await signIn(school, ['teacher'])).get('/leave')).body.data).toEqual([]);
  });
});

it('enforces the student limit of the plan', async () => {
  const small = await makeSchool();
  const boss = await signIn(small, ['school_admin']);
  const plan = await SubscriptionPlan.create({ name: 'Tiny', code: unique('tiny').toLowerCase(), price: '1.00', billingCycle: 'yearly', maxStudents: 1, trialDays: 0 });
  await runAsPlatform(() => SchoolSubscription.create({ schoolId: small.id, planId: plan.id, price: '1.00', status: 'active', startsOn: '2026-04-01', endsOn: '2027-03-31' }));
  const session = await ok(boss.post('/academics/sessions', { name: 'Y', startsOn: '2026-04-01', endsOn: '2027-03-31' }));
  const cls = await ok(boss.post('/academics/classes', { name: 'C', code: 'c' }));
  const section = await ok(boss.post('/academics/sections', { classId: cls.id, name: 'A' }));
  const results = await Promise.all([1, 2].map(() => boss.post('/students', studentBody({ sessionId: session.id, sectionId: section.id }))));
  expect(results.map((x) => x.status).sort()).toEqual([201, 422]);
});
