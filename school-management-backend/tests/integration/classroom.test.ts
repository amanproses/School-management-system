import { beforeAll, describe, expect, it } from 'vitest';
import { attendanceRate } from '../../src/modules/attendance/attendance.service.ts';
import { AcademicSession, AuditLog, ClassSubject, Employee, Homework, Parent, SchoolClass, Section, Student, StudentAttendance, StudentEnrollment, StudentParent, Subject, TeacherAssignment } from '../../src/database/models/index.ts';
import { runAsSchool } from '../../src/shared/context.ts';
import { today } from '../../src/shared/person.ts';
import { makeSchool, signIn, unique, type TestSchool } from '../helpers/factory.ts';

type Session = Awaited<ReturnType<typeof signIn>>;
let school: TestSchool;
let admin: Session, teacher: Session, other: Session, parent: Session, pupil: Session;
let session: string, a: string, b: string, maths: string, art: string, teacherId: string, otherId: string;
let kids: string[];
const shift = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const upload = async (who: Session, category: string) => {
  const res = await who.raw('post', `/files?category=${category}`).set('X-CSRF-Token', (who as unknown as { csrf: string }).csrf).attach('file', png, 'a.png');
  expect(res.status).toBe(201);
  return res.body.data.id as string;
};
const ok = async (request: PromiseLike<{ status: number; body: { data: never; error?: unknown } }>) => {
  const res = await request;
  expect([res.status < 300, res.body.error]).toEqual([true, undefined]);
  return res.body.data as Record<string, never> & { id: string };
};

beforeAll(async () => {
  school = await makeSchool();
  [admin, teacher, other, parent, pupil] = [await signIn(school, ['school_admin']), await signIn(school, ['teacher']), await signIn(school, ['teacher']), await signIn(school, ['parent'], 'parent'), await signIn(school, ['student'], 'student')];
  await runAsSchool(school.id, async () => {
    session = (await AcademicSession.create({ name: 'Now', startsOn: shift(-100), endsOn: shift(200), isCurrent: true })).id;
    const cls = await SchoolClass.create({ name: 'Class 1', code: 'C1' });
    [a, b] = [(await Section.create({ classId: cls.id, name: 'A' })).id, (await Section.create({ classId: cls.id, name: 'B' })).id];
    [maths, art] = [(await Subject.create({ name: 'Maths', code: 'M' })).id, (await Subject.create({ name: 'Art', code: 'A' })).id];
    await ClassSubject.create({ classId: cls.id, subjectId: maths });
    const hire = async (who: Session, code: string) => (await Employee.create({ firstName: code, fullName: code, employeeCode: code, phone: '+91 9000000001', joinedOn: '2020-01-01', qualifications: [], isTeacher: true, userId: who.user.id })).id;
    [teacherId, otherId] = [await hire(teacher, 'T1'), await hire(other, 'T2')];
    await TeacherAssignment.bulkCreate([{ sessionId: session, sectionId: a, subjectId: maths, employeeId: teacherId }, { sessionId: session, sectionId: b, subjectId: maths, employeeId: otherId }]);
    kids = [];
    for (const [i, sectionId] of [a, a, a, b].entries()) {
      const s = await Student.create({ firstName: `Kid${i}`, fullName: `Kid${i}`, admissionNumber: unique('N'), admittedOn: shift(-100), userId: i === 0 ? pupil.user.id : null });
      await s.update({ currentEnrollmentId: (await StudentEnrollment.create({ studentId: s.id, sessionId: session, classId: cls.id, sectionId, rollNumber: String(i), enrolledOn: shift(-100) })).id });
      kids.push(s.id);
    }
    const p = await Parent.create({ name: 'P', phone: '+91 9000000002', userId: parent.user.id });
    await StudentParent.create({ studentId: kids[1]!, parentId: p.id, relation: 'mother', isPrimary: true });
  });
});

describe('student attendance', () => {
  const mark = (who: Session, date: string, statuses: string[], sectionId = a, ids = kids) => who.put('/attendance/day', { sectionId, date, entries: statuses.map((status, i) => ({ studentId: ids[i], status })) });
  it('is marked by the assigned teacher once and seen by the parent', async () => {
    const day = await teacher.get(`/attendance/day?sectionId=${a}`);
    expect(day.body.data.rows.map((x: { fullName: string; status: null }) => [x.fullName, x.status])).toEqual([['Kid0', null], ['Kid1', null], ['Kid2', null]]);
    expect((await mark(teacher, today(), ['present', 'absent', 'late'])).body.data).toEqual({ saved: 3 });
    expect((await mark(teacher, today(), ['present', 'absent', 'late'])).body.data).toEqual({ saved: 0 });
    expect((await mark(teacher, today(), ['absent', 'absent', 'late'])).status).toBe(409);
    const seen = (await parent.get('/attendance')).body.data;
    expect(seen.map((x: { fullName: string; status: string }) => [x.fullName, x.status])).toEqual([['Kid1', 'absent']]);
    expect((await parent.get(`/attendance/students/${kids[1]}`)).body.data).toMatchObject({ total: 1, attended: 0, percent: 0 });
    expect((await parent.get(`/attendance/students/${kids[0]}`)).status).toBe(404);
    expect((await teacher.get('/attendance/sections')).body.data.sections).toMatchObject([{ id: a, total: 3, marked: 3, absent: 1 }]);
  });
  it('refuses other sections, other students, future days and days outside the session', async () => {
    expect((await other.get(`/attendance/day?sectionId=${a}`)).status).toBe(404);
    expect((await mark(other, shift(-1), ['present'])).status).toBe(404);
    expect((await mark(teacher, shift(-1), ['present'], a, [kids[3]!])).status).toBe(404);
    expect((await mark(teacher, shift(2), ['present'])).status).toBe(400);
    expect((await mark(teacher, shift(-150), ['present'])).status).toBe(422);
    expect((await mark(parent, shift(-1), ['present'])).status).toBe(403);
  });
  it('never stores a day twice when two people save together', async () => {
    const results = await Promise.all([teacher, admin, teacher, admin].map((who) => mark(who, shift(-3), ['present', 'present', 'present'])));
    expect(results.map((x) => x.status)).toEqual([200, 200, 200, 200]);
    expect(await runAsSchool(school.id, () => StudentAttendance.count({ where: { date: shift(-3) } }))).toBe(3);
  });
  it('changes a saved mark only with permission and a reason, and keeps the history', async () => {
    const row = await runAsSchool(school.id, () => StudentAttendance.findOne({ where: { studentId: kids[1]!, date: today() } }));
    const fix = (who: Session, body: object) => who.post(`/attendance/${row!.id}/corrections`, body);
    expect((await fix(teacher, { status: 'present', reason: 'Came late' })).status).toBe(403);
    expect((await fix(admin, { status: 'present', reason: '' })).status).toBe(400);
    await ok(fix(admin, { status: 'present', reason: 'Was in the library' }));
    expect((await parent.get(`/attendance/${row!.id}/corrections`)).body.data).toMatchObject([{ fromStatus: 'absent', toStatus: 'present', reason: 'Was in the library' }]);
    expect(await runAsSchool(school.id, () => AuditLog.count({ where: { action: 'attendance.correct', entityId: kids[1]! } }))).toBe(1);
  });
  it('counts half days as half', () => {
    expect(attendanceRate({ present: 6, late: 1, half_day: 1, absent: 1, leave: 1 })).toEqual({ total: 10, attended: 7.5, percent: 75 });
    expect(attendanceRate({}).percent).toBeNull();
  });
});

describe('timetable', () => {
  let first: string, second: string, room: string;
  const lesson = (over: object = {}) => ({ sessionId: session, sectionId: a, dayOfWeek: 1, periodId: first, subjectId: maths, employeeId: teacherId, roomId: room, ...over });
  beforeAll(async () => {
    first = (await ok(admin.post('/timetable/periods', { name: 'P1', startsAt: '08:00', endsAt: '08:45' }))).id;
    second = (await ok(admin.post('/timetable/periods', { name: 'P2', startsAt: '08:45', endsAt: '09:30' }))).id;
    room = (await ok(admin.post('/academics/rooms', { name: 'R1' }))).id;
  });
  it('refuses overlapping periods', async () => {
    expect((await admin.post('/timetable/periods', { name: 'P3', startsAt: '09:00', endsAt: '10:00' })).body.error.message).toContain('overlaps with P2');
    expect((await admin.patch(`/timetable/periods/${second}`, { startsAt: '08:30' })).status).toBe(409);
    expect((await admin.patch(`/timetable/periods/${second}`, { name: 'Second' })).status).toBe(200);
  });
  it('refuses a double booking of section, teacher or room and says which', async () => {
    const saved = await ok(admin.post('/timetable/entries', lesson()));
    const say = async (over: object) => { const res = await admin.post('/timetable/entries', lesson(over)); return [res.status, res.body.error.message]; };
    expect(await say({ employeeId: otherId, roomId: null })).toEqual([409, 'This section already has Maths in this period']);
    expect(await say({ sectionId: b, roomId: null })).toEqual([409, 'T1 already teaches Class 1 – A in this period']);
    expect(await say({ sectionId: b, employeeId: otherId })).toEqual([409, 'R1 is already used by Class 1 – A in this period']);
    expect((await say({ dayOfWeek: 2, subjectId: art }))[0]).toBe(422);
    const moved = await ok(admin.post('/timetable/entries', lesson({ periodId: second })));
    expect((await admin.patch(`/timetable/entries/${moved.id}`, { periodId: first })).status).toBe(409);
    expect((await admin.patch(`/timetable/entries/${moved.id}`, { roomId: null })).body.data).toMatchObject({ roomId: null, periodId: second });
    expect((await admin.delete(`/timetable/periods/${first}`)).status).toBe(409);
    expect((await teacher.delete(`/timetable/entries/${saved.id}`)).status).toBe(403);
  });
  it('holds when many people save the same slot at once', async () => {
    const results = await Promise.all(Array.from({ length: 5 }, () => admin.post('/timetable/entries', lesson({ dayOfWeek: 5, employeeId: null }))));
    expect(results.map((x) => x.status).sort()).toEqual([201, 409, 409, 409, 409]);
  });
  it('shows each person their own week', async () => {
    const mine = async (who: Session) => (await who.get('/timetable/mine')).body.data;
    expect(await mine(teacher)).toEqual([{ kind: 'teacher', id: teacherId, label: 'My timetable' }]);
    expect(await mine(parent)).toEqual([{ kind: 'section', id: a, label: 'Kid1, Class 1 – A' }]);
    expect((await pupil.get(`/timetable/week?sectionId=${a}`)).body.data.entries.length).toBeGreaterThan(0);
    expect((await pupil.get(`/timetable/week?sectionId=${b}`)).status).toBe(404);
    expect((await pupil.get(`/timetable/week?employeeId=${teacherId}`)).body.data.entries).toEqual([]);
  });
  it('keeps a teacher with lessons from being recorded as left', async () => {
    await runAsSchool(school.id, () => TeacherAssignment.destroy({ where: { employeeId: otherId } }));
    await ok(admin.post('/timetable/entries', lesson({ dayOfWeek: 4, sectionId: b, employeeId: otherId })));
    expect((await admin.post(`/employees/${otherId}/left`, { leftOn: today() })).body.error.message).toContain('1 lesson');
    await runAsSchool(school.id, () => TeacherAssignment.create({ sessionId: session, sectionId: b, subjectId: maths, employeeId: otherId }));
  });
});

describe('homework', () => {
  const give = (who: Session, over: object = {}) => who.post('/homework', { sectionId: a, subjectId: maths, title: 'Fractions', dueOn: shift(3), maxMarks: '20', ...over });
  it('goes from teacher to student, back with feedback, and to the parent', async () => {
    const fileId = await upload(teacher, 'homework');
    const work = await ok(give(teacher, { fileIds: [fileId] }));
    expect((await give(teacher, { sectionId: b })).status).toBe(422);
    expect((await other.get(`/homework/${work.id}`)).status).toBe(404);
    expect((await pupil.get(`/files/${fileId}`)).status).toBe(200);
    expect((await other.get(`/files/${fileId}`)).status).toBe(404);
    expect((await pupil.get('/homework')).body.data.map((x: { title: string }) => x.title)).toEqual(['Fractions']);

    const answer = await upload(pupil, 'submission');
    const sent = await ok(pupil.put(`/homework/${work.id}/submission`, { answer: 'Half', fileIds: [answer] }));
    expect((await teacher.get(`/files/${answer}`)).status).toBe(200);
    expect((await parent.get(`/files/${answer}`)).status).toBe(404);
    const detail = (await teacher.get(`/homework/${work.id}`)).body.data;
    expect([detail.canGrade, detail.work.length, detail.work[0].submission.answer]).toEqual([true, 3, 'Half']);
    expect((await parent.get(`/homework/${work.id}`)).body.data.work.map((x: { fullName: string }) => x.fullName)).toEqual(['Kid1']);

    const grade = (who: Session, body: object) => who.post(`/homework/submissions/${sent.id}/review`, body);
    expect((await grade(other, { status: 'graded', marks: '10' })).status).toBe(404);
    expect((await grade(teacher, { status: 'graded', marks: '21' })).status).toBe(422);
    expect((await grade(teacher, { status: 'returned' })).status).toBe(400);
    await ok(grade(teacher, { status: 'returned', feedback: 'Show the steps' }));
    await ok(pupil.put(`/homework/${work.id}/submission`, { answer: 'Half, because…' }));
    await ok(grade(teacher, { status: 'graded', marks: '18.5', feedback: 'Good' }));
    expect((await pupil.put(`/homework/${work.id}/submission`, { answer: 'x' })).status).toBe(422);
    expect((await pupil.get(`/homework/${work.id}`)).body.data.work[0].submission).toMatchObject({ marks: '18.50', feedback: 'Good', status: 'graded' });
    expect((await teacher.patch(`/homework/${work.id}`, { maxMarks: '10' })).status).toBe(422);
    expect((await teacher.patch(`/homework/${work.id}`, { title: 'Fractions 2' })).body.data).toMatchObject({ title: 'Fractions 2', allowLate: true });
  });
  it('applies the deadline', async () => {
    const late = (allowLate: boolean) => runAsSchool(school.id, () => Homework.create({ sessionId: session, sectionId: a, subjectId: maths, createdBy: teacher.user.id, title: 'Old', assignedOn: shift(-9), dueOn: shift(-2), allowLate }));
    const [closed, open] = [await late(false), await late(true)];
    expect((await pupil.put(`/homework/${closed.id}/submission`, { answer: 'x' })).status).toBe(422);
    expect((await ok(pupil.put(`/homework/${open.id}/submission`, { answer: 'x' }))).isLate).toBe(true);
    expect((await give(teacher, { assignedOn: shift(-9), dueOn: shift(-2) })).status).toBe(422);
  });
  it("cannot attach someone else's file", async () => {
    expect((await give(teacher, { fileIds: [await upload(pupil, 'submission')] })).status).toBe(404);
  });
});
