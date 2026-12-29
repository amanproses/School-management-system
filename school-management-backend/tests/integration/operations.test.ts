import { beforeAll, describe, expect, it } from 'vitest';
import { AcademicSession, BookCopy, SchoolClass, Section, Student, StudentEnrollment, StudentParent, Parent } from '../../src/database/models/index.ts';
import { runAsSchool } from '../../src/shared/context.ts';
import { makeSchool, signIn, type TestSchool } from '../helpers/factory.ts';

let school: TestSchool;
let admin: Awaited<ReturnType<typeof signIn>>;
let librarian: Awaited<ReturnType<typeof signIn>>;
let transport: Awaited<ReturnType<typeof signIn>>;
let parentSession: Awaited<ReturnType<typeof signIn>>;
let studentSession: Awaited<ReturnType<typeof signIn>>;
let sessionId: string;
let classId: string;
let sectionId: string;
let studentId: string;
let otherStudentId: string;

beforeAll(async () => {
  school = await makeSchool('Ops');
  admin = await signIn(school, ['school_admin']);
  librarian = await signIn(school, ['librarian']);
  transport = await signIn(school, ['transport_manager']);
  parentSession = await signIn(school, ['parent'], 'parent');
  studentSession = await signIn(school, ['student'], 'student');
  await runAsSchool(school.id, async () => {
    const session = await AcademicSession.create({ name: '2026-27', startsOn: '2026-04-01', endsOn: '2027-03-31', isCurrent: true });
    const cls = await SchoolClass.create({ name: 'Class 5', code: 'C5' });
    const sec = await Section.create({ classId: cls.id, name: 'A' });
    const s1 = await Student.create({ firstName: 'Ria', fullName: 'Ria Rao', admissionNumber: 'ADM1', admittedOn: '2026-04-01', userId: studentSession.user.id });
    const s2 = await Student.create({ firstName: 'Dev', fullName: 'Dev Das', admissionNumber: 'ADM2', admittedOn: '2026-04-01' });
    const p = await Parent.create({ name: 'Parent One', phone: '+91 9000000001', userId: parentSession.user.id });
    await StudentParent.create({ studentId: s1.id, parentId: p.id, relation: 'mother', isPrimary: true });
    await StudentEnrollment.create({ studentId: s1.id, sessionId: session.id, classId: cls.id, sectionId: sec.id, enrolledOn: '2026-04-01' });
    await StudentEnrollment.create({ studentId: s2.id, sessionId: session.id, classId: cls.id, sectionId: sec.id, enrolledOn: '2026-04-01' });
    [sessionId, classId, sectionId, studentId, otherStudentId] = [session.id, cls.id, sec.id, s1.id, s2.id];
  });
});

it('lets the transport office choose a session, and nothing else from academics', async () => {
  expect((await transport.get('/academics/sessions')).status).toBe(200);
  expect((await transport.get('/academics/classes')).status).toBe(403);
  expect((await transport.post('/academics/sessions', { name: 'X', startsOn: '2030-04-01', endsOn: '2031-03-31' })).status).toBe(403);
});

describe('library workflow', () => {
  it('skips copy numbers that are already in use', async () => {
    const make = async (body: object) => (await librarian.post('/library/books', { title: 'Numbers', author: 'A', copies: 0, ...body })).body.data;
    const book = await make({});
    const numbers = (r: { body: { data: { accessionNumber: string }[] } }) => r.body.data.map((c) => c.accessionNumber);
    const first = await librarian.post(`/library/books/${book.id}/copies`, { count: 1, accessionPrefix: 'IMP' });
    expect(numbers(first)).toEqual(['IMP00001']);
    await runAsSchool(school.id, () => BookCopy.create({ bookId: book.id, accessionNumber: 'IMP00003', status: 'available' }));
    expect(numbers(await librarian.post(`/library/books/${book.id}/copies`, { count: 3, accessionPrefix: 'IMP' }))).toEqual(['IMP00002', 'IMP00004', 'IMP00005']);
  });
  it('adds books and copies, issues to a student, prevents double issue, and returns with fine', async () => {
    const cat = await librarian.post('/library/categories', { name: 'Physics' });
    expect(cat.status).toBe(201);
    const book = await librarian.post('/library/books', { categoryId: cat.body.data.id, title: 'Mechanics', author: 'Author A', copies: 2 });
    expect(book.status).toBe(201);
    expect(book.body.data.totalCopies).toBe(2);
    expect(book.body.data.availableCopies).toBe(2);

    const detail = await librarian.get(`/library/books/${book.body.data.id}`);
    const copyId = detail.body.data.copies[0].id as string;
    const dueOn = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10);

    const issued = await librarian.post('/library/issues', { copyId, borrowerType: 'student', borrowerId: studentId, dueOn });
    expect(issued.status).toBe(201);
    const twice = await librarian.post('/library/issues', { copyId, borrowerType: 'student', borrowerId: otherStudentId, dueOn });
    expect(twice.status).toBe(409);

    const afterIssue = await librarian.get(`/library/books/${book.body.data.id}`);
    expect(afterIssue.body.data.availableCopies).toBe(1);

    const studentList = await studentSession.get('/library/issues');
    expect(studentList.status).toBe(200);
    expect(studentList.body.data).toHaveLength(1);

    const returned = await librarian.post(`/library/issues/${issued.body.data.id}/return`, { fineAmount: '25.00', finePaid: false });
    expect(returned.status).toBe(200);
    expect(returned.body.data.status).toBe('returned');

    const paid = await librarian.post(`/library/issues/${issued.body.data.id}/pay-fine`, {});
    expect(paid.status).toBe(200);
    expect(paid.body.data.finePaid).toBe(true);

    const afterReturn = await librarian.get(`/library/books/${book.body.data.id}`);
    expect(afterReturn.body.data.availableCopies).toBe(2);
  });
});

describe('transport workflow', () => {
  it('enforces seat capacity and stop ownership, and exposes assignment to the parent', async () => {
    const vehicle = await transport.post('/transport/vehicles', { registrationNumber: 'KA-01-1234', capacity: 1 });
    expect(vehicle.status).toBe(201);
    const driver = await transport.post('/transport/drivers', { name: 'Driver A', phone: '+91 9000012345', licenseNumber: 'DL-1' });
    const route = await transport.post('/transport/routes', { name: 'Route 1', vehicleId: vehicle.body.data.id, driverId: driver.body.data.id, monthlyFee: '1000' });
    const stop = await transport.post('/transport/stops', { routeId: route.body.data.id, name: 'Stop 1', pickupTime: '07:30', dropTime: '14:30' });

    const assigned = await transport.post('/transport/assignments', { studentId, sessionId, routeId: route.body.data.id, stopId: stop.body.data.id });
    expect(assigned.status).toBe(201);

    const over = await transport.post('/transport/assignments', { studentId: otherStudentId, sessionId, routeId: route.body.data.id, stopId: stop.body.data.id });
    expect(over.status).toBe(422);

    const parentView = await parentSession.get(`/transport/students/${studentId}`);
    expect(parentView.status).toBe(200);
    expect(parentView.body.data).toHaveLength(1);

    const parentOther = await parentSession.get(`/transport/students/${otherStudentId}`);
    expect(parentOther.status).toBe(404);
  });
});

describe('announcements, notifications, and reports', () => {
  it('targets announcements, fans out notifications, and serves scoped reports', async () => {
    const created = await admin.post('/announcements', {
      title: 'Holiday Notice', body: 'School is closed tomorrow.', category: 'holiday', targetAll: false,
      targets: [{ targetType: 'class', targetId: classId }], publish: true,
    });
    expect(created.status).toBe(201);

    const parentAlerts = await parentSession.get('/notifications');
    expect(parentAlerts.status).toBe(200);
    expect(parentAlerts.body.data.unread).toBeGreaterThanOrEqual(1);
    const noteId = parentAlerts.body.data.items[0].id as string;
    const read = await parentSession.post(`/notifications/${noteId}/read`, {});
    expect(read.status).toBe(200);

    const draft = await admin.post('/announcements', { title: 'Secret Draft', body: 'Not published yet', targetAll: true, publish: false });
    expect(draft.status).toBe(201);
    const parentAnnouncements = await parentSession.get('/announcements');
    expect(parentAnnouncements.text).toContain('Holiday Notice');
    expect(parentAnnouncements.text).not.toContain('Secret Draft');

    const overview = await admin.get('/reports/overview');
    expect(overview.status).toBe(200);
    expect(overview.body.data.people.students).toBe(2);

    const academic = await admin.get('/reports/academic');
    expect(academic.status).toBe(200);
    const financial = await admin.get('/reports/financial');
    expect(financial.status).toBe(200);
    const administrative = await admin.get('/reports/administrative');
    expect(administrative.status).toBe(200);
    expect(administrative.body.data.studentsByClass).toHaveLength(1);

    const csv = await admin.get('/reports/export?type=administrative');
    expect(csv.status).toBe(200);
    expect(csv.headers['content-type']).toContain('text/csv');
    expect(csv.text).toContain('Class 5');

    expect((await parentSession.get('/reports/financial')).status).toBe(403);
    expect(sectionId).toBeTruthy();
  });
});
