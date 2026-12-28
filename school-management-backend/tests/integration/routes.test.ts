import { beforeAll, describe, expect, it } from 'vitest';
import { AcademicSession, Announcement, Book, BookCategory, BookCopy, BookIssue, Department, Designation, Driver, Employee, EmployeeDocument, EmployeeLeave, ExaminationClass, Examination, ExamPaper, ExamType, FeeCategory, FeeDiscount, FeeInvoice, FeeStructure, GradeScale, MarkSheet, Notification, Payment, Refund, ReportCard, LeaveType, Parent, Room, SchoolClass, Section, StoredFile, Student, StudentAdmission, StudentDocument, StudentParent, StudentTransport, Subject, StudentAttendance, StudentEnrollment, StudentMark, TeacherAssignment, TimetableEntry, TimetablePeriod, TransportRoute, TransportStop, Homework, HomeworkSubmission, User, Vehicle } from '../../src/database/models/index.ts';
import { runAsSchool } from '../../src/shared/context.ts';
import { routeRegistry, type RouteInfo } from '../../src/shared/http/router.ts';
import { roleTemplates } from '../../src/shared/rbac/role-templates.ts';
import { makeSchool, makeUser, signIn, type TestSchool } from '../helpers/factory.ts';

type Session = Awaited<ReturnType<typeof signIn>>;
let a: TestSchool;
let b: TestSchool;
let adminB: Session;
let studentB: Session;
const adminPermissions: readonly string[] = roleTemplates.find((t) => t.code === 'school_admin')!.permissions;
/** One record of school A for each route prefix that takes an id. A new module must add itself here. */
const idsOfA: Record<string, string> = {};
/** Valid bodies, so a request reaches the ownership check instead of stopping at validation. */
const bodies: Record<string, () => object> = {
  'patch /users/:id': () => ({ name: 'Taken Over' }),
  'put /users/:id/roles': () => ({ roleIds: [b.roles.get('staff')!.id] }),
  'put /users/:id/status': () => ({ status: 'inactive' }),
  'patch /roles/:id': () => ({ name: 'Taken Over' }),
  'put /roles/:id/status': () => ({ isActive: false }),
  'put /academics/classes/:id/subjects': () => ({ subjects: [] }),
  'put /fee-setup/structures/:id': () => feeStructureOfB,
};
let feeStructureOfB: object = {};
const someId = crypto.randomUUID();
Object.assign(bodies, {
  'put /students/:id/section': () => ({ sectionId: someId }),
  'post /students/:id/leave': () => ({ status: 'withdrawn', reason: 'Moved away' }),
  'post /students/:id/documents': () => ({ name: 'Doc', fileId: someId }),
  'post /students/:id/account': () => ({ email: 'taken-over@example.test' }),
  'post /parents/:id/children': () => ({ studentId: someId, relation: 'mother' }),
  'post /parents/:id/account': () => ({ email: 'taken-over@example.test' }),
  'post /admissions/:id/status': () => ({ status: 'applied' }),
  'post /admissions/:id/enrol': () => ({ sectionId: someId }),
  'post /admissions/:id/documents': () => ({ name: 'Doc', fileId: someId }),
  'post /employees/:id/account': () => ({ email: 'taken-over@example.test', roleIds: [b.roles.get('staff')!.id] }),
  'post /employees/:id/documents': () => ({ name: 'Doc', fileId: someId }),
  'patch /employees/assignments/:id': () => ({ employeeId: someId }),
  'post /attendance/:id/corrections': () => ({ status: 'late', reason: 'Wrong entry' }),
  'put /exams/:id/papers': () => ({ classId: crypto.randomUUID(), papers: [] }),
  'put /exams/sheets/:id/marks': () => ({ marks: [] }),
  'post /exams/sheets/:id/review': () => ({ status: 'approved' }),
  'post /exams/marks/:id/correct': () => ({ status: 'absent', reason: 'Because' }),
  'post /fees/invoices/:id/discount': () => ({ amount: '5', reason: 'Because' }),
  'post /fees/invoices/:id/waive': () => ({ reason: 'Because' }),
  'post /fees/invoices/:id/cancel': () => ({ reason: 'Because' }),
  'post /fees/payments/:id/refund': () => ({ amount: '5', reason: 'Because' }),
  'put /homework/:id/submission': () => ({ answer: 'Mine' }),
  'post /homework/submissions/:id/review': () => ({ status: 'returned', feedback: 'Again' }),
  'post /leave/:id/review': () => ({ status: 'approved' }),
  'post /library/books/:id/copies': () => ({ count: 1 }),
  'patch /library/copies/:id': () => ({ status: 'damaged' }),
  'post /library/issues/:id/return': () => ({}),
});
const key = (r: RouteInfo) => `${r.method} ${r.path}`;
const prefixOf = (path: string) => path.split('/:')[0]!;
const schoolRoutes = () => routeRegistry.filter((r) => r.access === 'school' || r.access === 'school-member');

beforeAll(async () => {
  [a, b] = [await makeSchool('A'), await makeSchool('B')];
  adminB = await signIn(b, ['school_admin']);
  studentB = await signIn(b, ['student'], 'student');
  const user = await makeUser(a, ['teacher']);
  idsOfA['/users'] = user.id;
  idsOfA['/roles'] = a.roles.get('teacher')!.id;
  idsOfA['/files'] = await runAsSchool(a.id, async () => (await StoredFile.create({ storageKey: `${a.id}/logo/x.png`, originalName: 'x.png', mimeType: 'image/png', size: 1, category: 'logo' })).id);
  const setup = async (tag: string) => {
    const session = await AcademicSession.create({ name: `S ${tag}`, startsOn: '2026-04-01', endsOn: '2027-03-31' });
    const schoolClass = await SchoolClass.create({ name: `C ${tag}`, code: `C${tag}` });
    const category = await FeeCategory.create({ name: `F ${tag}` });
    return { session, schoolClass, category };
  };
  await runAsSchool(a.id, async () => {
    const { session, schoolClass, category } = await setup('A');
    Object.assign(idsOfA, {
      '/academics/sessions': session.id, '/academics/classes': schoolClass.id, '/fee-setup/categories': category.id,
      '/academics/sections': (await Section.create({ classId: schoolClass.id, name: 'A' })).id, '/academics/subjects': (await Subject.create({ name: 'Sub A', code: 'SA' })).id,
      '/academics/departments': (await Department.create({ name: 'Dep A' })).id, '/academics/designations': (await Designation.create({ name: 'Des A' })).id, '/academics/rooms': (await Room.create({ name: 'Room A' })).id,
      '/fee-setup/structures': (await FeeStructure.create({ sessionId: session.id, classId: schoolClass.id, name: 'Fees A', totalAmount: '100.00' })).id,
    });
  });
  await runAsSchool(a.id, async () => {
    const [sessionId, classId, sectionId, fileId] = [idsOfA['/academics/sessions']!, idsOfA['/academics/classes']!, idsOfA['/academics/sections']!, idsOfA['/files']!];
    const person = { firstName: 'Secret', fullName: 'Secret Person', phone: '+91 9000000009' };
    const student = await Student.create({ ...person, admissionNumber: 'A1', admittedOn: '2026-04-01' });
    const parent = await Parent.create({ name: 'Secret Parent', phone: '+91 9000000009' });
    const employee = await Employee.create({ ...person, employeeCode: 'E1', joinedOn: '2026-04-01', qualifications: [], isTeacher: true });
    const admission = await StudentAdmission.create({ firstName: 'Secret', fullName: 'Secret Person', applicationNumber: 'P1', sessionId, classId, guardianName: 'Secret Parent', guardianRelation: 'mother', guardianPhone: '+91 9000000009' });
    const type = await LeaveType.create({ name: 'Secret Leave' });
    Object.assign(idsOfA, {
      '/students': student.id, '/parents': parent.id, '/employees': employee.id, '/admissions': admission.id, '/leave/types': type.id,
      '/parents/links': (await StudentParent.create({ studentId: student.id, parentId: parent.id, relation: 'mother' })).id,
      '/students/documents': (await StudentDocument.create({ studentId: student.id, name: 'Doc', fileId })).id, '/employees/documents': (await EmployeeDocument.create({ employeeId: employee.id, name: 'Doc', fileId })).id,
      '/employees/assignments': (await TeacherAssignment.create({ sessionId, sectionId, employeeId: employee.id })).id,
      '/leave': (await EmployeeLeave.create({ employeeId: employee.id, leaveTypeId: type.id, startsOn: '2026-05-01', endsOn: '2026-05-01', days: 1, reason: 'Rest' })).id,
    });
  });
  await runAsSchool(a.id, async () => {
    const [sessionId, classId, sectionId, subjectId, studentId] = ['/academics/sessions', '/academics/classes', '/academics/sections', '/academics/subjects', '/students'].map((k) => idsOfA[k]!) as [string, string, string, string, string];
    await StudentEnrollment.create({ studentId, sessionId, classId, sectionId, enrolledOn: '2026-04-01' });
    const period = await TimetablePeriod.create({ name: 'Secret Period', startsAt: '08:00:00', endsAt: '08:45:00' });
    const payment = await Payment.create({ receiptNumber: 'SECRETRCT', studentId, amount: '50.00', method: 'cash', paidOn: '2026-04-02' });
    const homework = await Homework.create({ sessionId, sectionId, subjectId, createdBy: user.id, title: 'Secret Work', assignedOn: '2026-04-02', dueOn: '2026-04-09' });
    Object.assign(idsOfA, {
      '/attendance': (await StudentAttendance.create({ studentId, sessionId, sectionId, date: '2026-04-02', status: 'present' })).id, '/attendance/students': studentId,
      '/timetable/periods': period.id, '/timetable/entries': (await TimetableEntry.create({ sessionId, sectionId, dayOfWeek: 1, periodId: period.id, subjectId, employeeId: idsOfA['/employees']! })).id,
      '/fees/invoices': (await FeeInvoice.create({ invoiceNumber: 'SECRETINV', studentId, sessionId, classId, title: 'Secret Fee', issuedOn: '2026-04-01', dueOn: '2099-04-01', subtotal: '100.00', total: '100.00', balance: '100.00' })).id,
      '/fees/payments': payment.id, '/fees/students': studentId, '/fees/refunds': (await Refund.create({ paymentId: payment.id, amount: '1.00', reason: 'Secret', parts: [] })).id,
      '/fees/discounts': (await FeeDiscount.create({ studentId, sessionId, name: 'Secret Grant', kind: 'percent', value: '10' })).id,
      '/homework': homework.id, '/homework/submissions': (await HomeworkSubmission.create({ homeworkId: homework.id, studentId, answer: 'Secret', submittedAt: new Date() })).id,
    });
  });
  await runAsSchool(a.id, async () => {
    const [sessionId, classId, sectionId, subjectId, studentId] = ['/academics/sessions', '/academics/classes', '/academics/sections', '/academics/subjects', '/students'].map((k) => idsOfA[k]!) as [string, string, string, string, string];
    const [type, scale] = [await ExamType.create({ name: 'Secret Type' }), await GradeScale.create({ name: 'Secret Scale', bands: [{ grade: 'A', from: 0, remark: null }] })];
    const exam = await Examination.create({ sessionId, examTypeId: type.id, gradeScaleId: scale.id, name: 'Secret Exam', startsOn: '2026-05-01', endsOn: '2026-05-09' });
    await ExaminationClass.create({ examinationId: exam.id, classId });
    const paper = await ExamPaper.create({ examinationId: exam.id, classId, subjectId, date: '2026-05-01', startsAt: '09:00:00', endsAt: '10:00:00', maxMarks: '100', passMarks: '33' });
    Object.assign(idsOfA, {
      '/exams': exam.id, '/exams/types': type.id, '/exams/grade-scales': scale.id, '/exams/students': studentId,
      '/exams/sheets': (await MarkSheet.create({ examinationId: exam.id, paperId: paper.id, sessionId, sectionId, subjectId })).id, '/exams/marks': (await StudentMark.create({ paperId: paper.id, studentId, marks: '50' })).id,
      '/exams/report-cards': (await ReportCard.create({ examinationId: exam.id, studentId, classId, sectionId, version: 1, total: '50', maxTotal: '100', percentage: '50', grade: 'A', result: 'pass', content: { exam: 'Secret Exam', session: 'S', student: 'Secret Person', admissionNumber: 'A1', className: 'C', section: 'A', rollNumber: null, lines: [] } })).id,
    });
    const bookCat = await BookCategory.create({ name: 'Secret Category' });
    const book = await Book.create({ categoryId: bookCat.id, title: 'Secret Book', author: 'Secret Author', totalCopies: 1, availableCopies: 0 });
    const copy = await BookCopy.create({ bookId: book.id, accessionNumber: 'SECRETACC', status: 'issued' });
    const bookIssue = await BookIssue.create({ copyId: copy.id, bookId: book.id, studentId, issuedBy: user.id, issuedOn: '2026-04-02', dueOn: '2026-04-16' });
    const vehicle = await Vehicle.create({ registrationNumber: 'SECRETBUS', capacity: 20 });
    const driver = await Driver.create({ name: 'Secret Driver', phone: '+91 9000000010', licenseNumber: 'SECRETDL' });
    const route = await TransportRoute.create({ name: 'Secret Route', vehicleId: vehicle.id, driverId: driver.id, monthlyFee: '100.00' });
    const stop = await TransportStop.create({ routeId: route.id, name: 'Secret Stop' });
    const assignment = await StudentTransport.create({ studentId, sessionId, routeId: route.id, stopId: stop.id, startsOn: '2026-04-01' });
    const announcement = await Announcement.create({ title: 'Secret Notice', body: 'Hidden', createdBy: user.id, status: 'published', publishedAt: new Date() });
    const notification = await Notification.create({ userId: user.id, title: 'Secret Ping', body: 'Hidden' });
    Object.assign(idsOfA, {
      '/library/categories': bookCat.id, '/library/books': book.id, '/library/copies': copy.id, '/library/issues': bookIssue.id,
      '/transport/vehicles': vehicle.id, '/transport/drivers': driver.id, '/transport/routes': route.id, '/transport/stops': stop.id,
      '/transport/assignments': assignment.id, '/transport/students': studentId,
      '/announcements': announcement.id, '/notifications': notification.id,
    });
  });
  await runAsSchool(b.id, async () => {
    // The administrator of B has a staff record, so requests reach the ownership check.
    await Employee.create({ firstName: 'Own', fullName: 'Own Person', employeeCode: 'E9', phone: '+91 9000000008', joinedOn: '2026-04-01', qualifications: [], userId: adminB.user.id });
    const { session, schoolClass, category } = await setup('B');
    feeStructureOfB = { sessionId: session.id, classId: schoolClass.id, name: 'Fees B', items: [{ categoryId: category.id, amount: '100' }], installments: [{ name: 'One', dueOn: '2026-05-01', amount: '100' }] };
  });
});

describe('tenant isolation over HTTP', () => {
  const withId = schoolRoutes().filter((r) => r.path.includes('/:'));
  it.each(withId.map((r) => [key(r), r] as const))('%s returns 404 for another school', async (_name, route) => {
    const id = idsOfA[prefixOf(route.path)];
    expect(id, `Add a school A record for ${prefixOf(route.path)}`).toBeDefined();
    // Actions only a parent or student may take are tried by a student of B.
    const who = route.permission.some((p) => adminPermissions.includes(p)) || !route.permission.length ? adminB : studentB;
    const res = await who.request(route.method, route.path.replace(/:\w+/, id!)).set('Idempotency-Key', crypto.randomUUID()).send(bodies[key(route)]?.() ?? {});
    expect([res.status, res.body.error?.code]).toEqual([404, 'NOT_FOUND']);
  });
  const lists = schoolRoutes().filter((r) => r.method === 'get' && !r.path.includes('/:') && !r.path.endsWith('/export'));
  it.each(lists.map((r) => [key(r), r] as const))('%s lists nothing from another school', async (_name, route) => {
    const res = await adminB.get(`${route.path}?pageSize=100`);
    expect(res.status).toBe(200);
    expect(res.text).not.toContain(a.id);
    expect(res.text).not.toMatch(/Fees A|Secret/);
    for (const id of Object.values(idsOfA)) expect(res.text).not.toContain(id);
  });
  it('ignores a school id sent by the client', async () => {
    const res = await adminB.post('/users', { name: 'Placed User', email: `p${Date.now()}@example.test`, schoolId: a.id, roleIds: [b.roles.get('staff')!.id] });
    expect(res.status).toBe(201);
    expect(await runAsSchool(b.id, () => User.count({ where: { id: res.body.data.id } }))).toBe(1);
  });
  it('rejects a role of another school', async () => {
    const res = await adminB.post('/users', { name: 'Wrong Role', email: `w${Date.now()}@example.test`, roleIds: [a.roles.get('staff')!.id] });
    expect(res.status).toBe(404);
  });
});

describe('permission matrix', () => {
  it.each(roleTemplates.map((t) => [t.code, t] as const))('%s is refused every route it has no permission for', async (code, template) => {
    const session = await signIn(b, [code], code === 'parent' || code === 'student' ? code : 'staff');
    for (const route of schoolRoutes().filter((r) => r.access === 'school')) {
      if (route.permission.some((p) => template.permissions.includes(p))) continue;
      const res = await session.request(route.method, route.path.replace(/:\w+/g, crypto.randomUUID())).send({});
      expect([key(route), res.status]).toEqual([key(route), 403]);
    }
  });
  it('keeps platform routes away from every school user, and school routes away from platform users', async () => {
    const platform = await signIn(null, [], 'platform');
    for (const route of routeRegistry.filter((x) => x.access === 'platform')) {
      const res = await adminB.request(route.method, route.path.replace(/:\w+/g, crypto.randomUUID())).send({});
      expect([key(route), res.status]).toEqual([key(route), 403]);
    }
    for (const route of schoolRoutes()) {
      const res = await platform.request(route.method, route.path.replace(/:\w+/g, crypto.randomUUID())).send({});
      expect([key(route), res.status]).toEqual([key(route), 403]);
    }
  });
  it('refuses every protected route to anonymous users', async () => {
    const { Client } = await import('../helpers/factory.ts');
    for (const route of routeRegistry.filter((r) => r.access !== 'public')) {
      const res = await new Client().request(route.method, route.path.replace(/:\w+/g, crypto.randomUUID())).send({});
      expect([key(route), res.status]).toEqual([key(route), 401]);
    }
  });
  it('keeps the list of public routes deliberate', () => {
    expect(routeRegistry.filter((r) => r.access === 'public').map(key).sort()).toEqual([
      'get /auth/activation', 'get /health/live', 'get /health/ready', 'get /registrations/info', 'post /auth/activate', 'post /auth/forgot-password',
      'post /auth/login', 'post /auth/logout', 'post /auth/refresh', 'post /auth/reset-password', 'post /fees/webhooks/razorpay', 'post /registrations',
    ]);
  });
});
