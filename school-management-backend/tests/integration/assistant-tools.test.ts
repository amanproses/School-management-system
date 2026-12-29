import { beforeAll, describe, expect, it } from 'vitest';
import { AcademicSession, Employee, Examination, ExaminationClass, ExamPaper, ExamType, FeeInvoice, GradeScale, Homework, HomeworkSubmission, Parent, Payment, ReportCard, Role, School, SchoolClass, Section, Student, StudentAttendance, StudentEnrollment, StudentParent, Subject, TeacherAssignment, TimetableEntry, TimetablePeriod, UserRole } from '../../src/database/models/index.ts';
import { loadPermissions } from '../../src/middleware/authenticate.ts';
import { datasets, datasetsFor, definitionOf, fieldsFor } from '../../src/modules/assistant/datasets.ts';
import { runTool, toolsFor } from '../../src/modules/assistant/tools.ts';
import { AuthContext } from '../../src/shared/auth-context.ts';
import { getContext, runAsSchool } from '../../src/shared/context.ts';
import { gridRegistry } from '../../src/shared/grid/export.ts';
import { callRoute, routeRegistry } from '../../src/shared/http/router.ts';
import { roleTemplates } from '../../src/shared/rbac/role-templates.ts';
import { makeSchool, signIn, type TestSchool } from '../helpers/factory.ts';

type Session = Awaited<ReturnType<typeof signIn>>;
type UserType = 'platform' | 'staff' | 'parent' | 'student';
interface Setup { school: TestSchool; students: string[]; sections: string[]; invoice: string; homework: string; exam: string; parent: Session; student: Session; teacher: Session }

/** The same user the HTTP client signs in as, with permissions read from the database. */
const authOf = async ({ user }: Session) => new AuthContext({ userId: user.id, name: user.name, email: user.email, userType: user.userType as UserType, schoolId: user.schoolId, sessionId: 'test', permissions: await loadPermissions(user.id) });
/* eslint-disable-next-line @typescript-eslint/no-explicit-any -- each tool has its own shape, which the tests check */
type Loose = any;
async function use(who: Session, name: string, input: object = {}): Promise<Loose> {
  const result = await runTool(await authOf(who), name, input);
  if (!result.ok) throw new Error(`${name}: ${result.error.code} ${result.error.message}`);
  return result.data;
}
const refused = async (who: Session, name: string, input: object) => {
  const result = await runTool(await authOf(who), name, input);
  return result.ok ? null : result.error;
};

async function fill(tag: string): Promise<Setup> {
  const school = await makeSchool(tag);
  const [parent, student, teacher] = [await signIn(school, ['parent'], 'parent'), await signIn(school, ['student'], 'student'), await signIn(school, ['teacher'])];
  const made = await runAsSchool(school.id, async () => {
    const session = await AcademicSession.create({ name: '2026-27', startsOn: '2026-04-01', endsOn: '2027-03-31', isCurrent: true });
    const [eight, nine] = [await SchoolClass.create({ name: 'Class 8', code: 'C8', sortOrder: 8 }), await SchoolClass.create({ name: 'Class 9', code: 'C9', sortOrder: 9 })];
    const sections = [await Section.create({ classId: eight.id, name: 'A' }), await Section.create({ classId: nine.id, name: 'A' })];
    const maths = await Subject.create({ name: 'Maths', code: 'MAT' });
    const person = { phone: '+91 9000000001' };
    const students = [];
    for (const [i, name] of [`Asha ${tag}`, `Bala ${tag}`, `Chitra ${tag}`].entries()) {
      const section = sections[i === 2 ? 1 : 0]!;
      const row = await Student.create({ ...person, firstName: name, fullName: name, admissionNumber: `N${i}`, admittedOn: '2026-04-01', medicalNotes: 'PRIVATE-NOTE', dateOfBirth: '2012-02-03', userId: i === 0 ? student.user.id : null });
      const enrollment = await StudentEnrollment.create({ studentId: row.id, sessionId: session.id, classId: section.classId, sectionId: section.id, enrolledOn: '2026-04-01', rollNumber: String(i + 1) });
      await row.update({ currentEnrollmentId: enrollment.id });
      students.push(row);
    }
    const guardian = await Parent.create({ name: `Parent ${tag}`, ...person, userId: parent.user.id });
    await StudentParent.create({ studentId: students[0]!.id, parentId: guardian.id, relation: 'mother' });
    const employee = await Employee.create({ ...person, firstName: 'Tara', fullName: `Tara ${tag}`, employeeCode: 'E1', joinedOn: '2026-04-01', qualifications: [], isTeacher: true, salary: '43210.00', userId: teacher.user.id });
    await TeacherAssignment.create({ sessionId: session.id, sectionId: sections[0]!.id, subjectId: maths.id, employeeId: employee.id });
    const period = await TimetablePeriod.create({ name: 'First', startsAt: '08:00:00', endsAt: '08:45:00' });
    await TimetableEntry.create({ sessionId: session.id, sectionId: sections[0]!.id, dayOfWeek: 1, periodId: period.id, subjectId: maths.id, employeeId: employee.id });
    // 0.10 + 0.20 shows whether anything is added up in floating point.
    const invoices = [];
    for (const [i, [who, total, paid, dueOn]] of ([[0, '1000.10', '0.00', '2099-05-01'], [1, '2000.20', '500.00', '2099-05-20'], [2, '700.00', '0.00', '2099-06-01']] as const).entries())
      invoices.push(await FeeInvoice.create({ invoiceNumber: `INV${i}`, studentId: students[who]!.id, sessionId: session.id, classId: who === 2 ? nine.id : eight.id, title: 'Term 1', issuedOn: '2026-04-01', dueOn, subtotal: total, total, paid, balance: (Number(total) - Number(paid)).toFixed(2), status: Number(paid) ? 'partially_paid' : 'pending' }));
    await Payment.create({ receiptNumber: 'R1', studentId: students[1]!.id, amount: '500.00', method: 'cash', paidOn: '2026-04-05' });
    for (const [i, status] of (['present', 'absent', 'late'] as const).entries()) await StudentAttendance.create({ studentId: students[i]!.id, sessionId: session.id, sectionId: sections[i === 2 ? 1 : 0]!.id, date: '2026-06-01', status, note: 'PRIVATE-NOTE' });
    const homework = await Homework.create({ sessionId: session.id, sectionId: sections[0]!.id, subjectId: maths.id, createdBy: teacher.user.id, title: 'Fractions', instructions: 'Solve page 4', assignedOn: '2026-06-01', dueOn: '2099-06-09' });
    await HomeworkSubmission.create({ homeworkId: homework.id, studentId: students[1]!.id, answer: 'PRIVATE-ANSWER', submittedAt: new Date() });
    const [type, scale] = [await ExamType.create({ name: 'Unit' }), await GradeScale.create({ name: 'Scale', bands: [{ grade: 'A', from: 0, remark: null }] })];
    const exam = await Examination.create({ sessionId: session.id, examTypeId: type.id, gradeScaleId: scale.id, name: 'Unit test 1', startsOn: '2026-07-01', endsOn: '2026-07-05', status: 'published' });
    await ExaminationClass.create({ examinationId: exam.id, classId: eight.id });
    await ExamPaper.create({ examinationId: exam.id, classId: eight.id, subjectId: maths.id, date: '2026-07-01', startsAt: '09:00:00', endsAt: '10:00:00', maxMarks: '100', passMarks: '33' });
    for (const i of [0, 1]) {
      const marks = i ? '40.00' : '81.00';
      await ReportCard.create({ examinationId: exam.id, studentId: students[i]!.id, classId: eight.id, sectionId: sections[0]!.id, version: 1, total: marks, maxTotal: '100.00', percentage: marks, grade: 'A', result: 'pass', content: { exam: 'Unit test 1', session: '2026-27', student: students[i]!.fullName, admissionNumber: `N${i}`, className: 'Class 8', section: 'A', rollNumber: '1', lines: [{ subject: 'Maths', code: 'MAT', maxMarks: '100', passMarks: '33', status: 'present', marks, remark: null, grade: 'A', passed: true }] } });
    }
    return { students: students.map((s) => s.id), sections: sections.map((s) => s.id), invoice: invoices[0]!.id, homework: homework.id, exam: exam.id };
  });
  return { school, parent, student, teacher, ...made };
}

let a: Setup;
let b: Setup;
let admin: Session;
let platform: Session;
beforeAll(async () => {
  [a, b] = [await fill('Alpha'), await fill('Beta')];
  admin = await signIn(a.school, ['school_admin']);
  platform = await signIn(null, [], 'platform');
});
const every = Object.keys(datasets);
const typeOf = (role: string): UserType => (role === 'parent' || role === 'student' ? role : 'staff');

describe('calling routes from inside the server', () => {
  it('checks access, validates input and keeps to the school of the user', async () => {
    const [school, parent] = [await authOf(admin), await authOf(a.parent)];
    await expect(callRoute(parent, '/employees')).rejects.toMatchObject({ status: 403 });
    await expect(callRoute(school, '/platform/schools')).rejects.toMatchObject({ status: 403 });
    await expect(callRoute(school, '/students', { query: { sort: 'medicalNotes:asc' } })).rejects.toMatchObject({ status: 400 });
    await expect(callRoute(school, '/students/:id', { params: { id: 'x' } })).rejects.toThrow();
    await expect(callRoute(school, '/students/:id', { params: { id: b.students[0]! } })).rejects.toMatchObject({ status: 404 });
    // The caller's own context is not left changed.
    expect(getContext()).toBeUndefined();
  });
  it('can reach neither public routes, nor files, nor anything that writes', async () => {
    const auth = await authOf(admin);
    for (const route of routeRegistry.filter((r) => r.access === 'public')) await expect(callRoute(auth, route.path)).rejects.toThrow('No signed-in GET route');
    const reads = new Set(routeRegistry.filter((r) => r.method === 'get').map((r) => r.path));
    for (const route of routeRegistry.filter((r) => !reads.has(r.path))) await expect(callRoute(auth, route.path)).rejects.toThrow('No signed-in GET route');
    await expect(callRoute(auth, '/students/export', { query: { format: 'csv' } })).rejects.toThrow('needs an HTTP response');
  });
  it('stops when the school is suspended', async () => {
    const closed = await makeSchool('Closed');
    const auth = await authOf(await signIn(closed, ['school_admin']));
    expect((await runTool(auth, 'search_records', { dataset: 'students' })).ok).toBe(true);
    await School.update({ status: 'suspended' }, { where: { id: closed.id } });
    expect(await runTool(auth, 'search_records', { dataset: 'students' })).toMatchObject({ ok: false, error: { code: 'SCHOOL_SUSPENDED' } });
  });
});

describe('dataset list', () => {
  it.each(every)('%s names a real list and real fields', (name) => {
    const def = definitionOf(name);
    expect(datasets[name]!.fields.filter((f) => !def.fields[f])).toEqual([]);
  });
  it('leaves out salary, birth dates, account status and free text about health', () => {
    const offered = every.flatMap((n) => [...datasets[n]!.fields, ...(datasets[n]!.extra ?? [])]);
    for (const field of ['salary', 'dateOfBirth', 'accountStatus', 'licenseNumber', 'reason', 'reviewNote', 'note', 'adminEmail', 'photoFileId']) expect(offered).not.toContain(field);
    for (const route of ['/users', '/roles', '/audit-logs', '/platform/users', '/platform/audit-logs']) {
      expect(gridRegistry.has(route)).toBe(true);
      expect(Object.values(datasets).map((d) => d.route)).not.toContain(route);
    }
  });
  it('refuses a hidden field in columns, filters, sorting, sums and groups', async () => {
    for (const [tool, extra] of [
      ['search_records', { fields: ['salary'] }], ['search_records', { sort: 'salary:desc' }], ['search_records', { filters: [{ field: 'salary', operator: 'gt', value: 1 }] }],
      ['summarize_records', { measures: [{ field: 'salary', measure: 'sum' }] }], ['summarize_records', { groupBy: 'salary' }], ['summarize_records', { filters: [{ field: 'salary', operator: 'gt', value: 1 }] }],
    ] as const) expect(await refused(admin, tool, { dataset: 'staff', ...extra })).toMatchObject({ code: 'BAD_REQUEST' });
  });
});

describe('same answers as the screens', () => {
  it.each(roleTemplates.map((t) => t.code))('%s gets the totals of the real lists and nothing else', async (role) => {
    const who = role === 'parent' ? a.parent : role === 'student' ? a.student : role === 'teacher' ? a.teacher : await signIn(a.school, [role], typeOf(role));
    const auth = await authOf(who);
    const offered = datasetsFor(auth);
    for (const name of every) {
      const http = await who.get(datasets[name]!.route);
      expect([name, offered.includes(name)]).toEqual([name, http.status === 200]);
      if (http.status !== 200) {
        if (toolsFor(auth).some((t) => t.name === 'search_records')) expect([name, (await refused(who, 'search_records', { dataset: name }))?.code]).toEqual([name, 'INVALID_INPUT']);
        continue;
      }
      const total = http.body.meta.total as number;
      const [list, sums] = [await use(who, 'search_records', { dataset: name }), await use(who, 'summarize_records', { dataset: name })];
      expect([name, list.total, sums.total.count]).toEqual([name, total, total]);
    }
  });
  it('platform users get platform lists only', async () => {
    const auth = await authOf(platform);
    expect(datasetsFor(auth)).toEqual(['schools', 'school_applications', 'plans']);
    expect((await use(platform, 'search_records', { dataset: 'schools' })).total).toBe((await platform.get('/platform/schools')).body.meta.total);
    expect(await use(platform, 'get_today')).toHaveProperty('activeSchools');
  });
  it.each(every)('%s can be grouped by every field, and the groups add up', async (name) => {
    const who = datasets[name]!.route.startsWith('/platform') ? platform : admin;
    const def = definitionOf(name);
    for (const field of fieldsFor(name, await authOf(who))) {
      const type = def.fields[field]!.type;
      for (const groupBy of type === 'date' ? [field, `${field}:month`] : [field]) {
        const measures = type === 'number' || type === 'money' ? [{ field, measure: 'sum' }] : [];
        const { total, groups, moreGroups } = await use(who, 'summarize_records', { dataset: name, groupBy, measures, limit: 100 });
        if (!moreGroups) expect([groupBy, groups.reduce((n: number, g: Loose) => n + g.count, 0)]).toEqual([groupBy, total.count]);
      }
    }
  });
});

describe('isolation', () => {
  it('never returns anything of another school', async () => {
    const auth = await authOf(admin);
    for (const dataset of datasetsFor(auth)) expect(JSON.stringify(await use(admin, 'search_records', { dataset, limit: 50 }))).not.toContain('Beta');
    for (const [tool, input] of [['get_student_overview', { studentId: b.students[0] }], ...(['homework', 'exam', 'invoice'] as const).map((kind) => ['get_details', { kind, id: b[kind] }] as const)] as const)
      expect([tool, (await refused(admin, tool, input))?.code]).toEqual([tool, 'NOT_FOUND']);
    expect((await use(admin, 'get_timetable', { sectionId: b.sections[0] })).timetables[0].lessons).toEqual([]);
  });
  it('shows a parent and a student only their own records', async () => {
    for (const who of [a.parent, a.student]) {
      expect((await use(who, 'search_records', { dataset: 'students' })).records.map((r: Loose) => r.fullName)).toEqual(['Asha Alpha']);
      expect((await use(who, 'summarize_records', { dataset: 'invoices', measures: [{ field: 'balance', measure: 'sum' }] })).total).toEqual({ count: 1, sum_balance: '1000.10' });
      expect((await refused(who, 'get_student_overview', { studentId: a.students[1] }))?.code).toBe('NOT_FOUND');
      expect((await refused(who, 'get_report', { type: 'financial' }))?.code).toBe('NOT_AVAILABLE');
      expect((await refused(who, 'get_timetable', { sectionId: a.sections[1] }))?.code).toBe('NOT_FOUND');
      expect((await use(who, 'get_details', { kind: 'homework', id: a.homework })).work.map((w: Loose) => w.student)).toEqual(['Asha Alpha']);
    }
  });
  it('shows a teacher only assigned sections', async () => {
    expect((await use(a.teacher, 'search_records', { dataset: 'students' })).records.map((r: Loose) => r.fullName)).toEqual(['Asha Alpha', 'Bala Alpha']);
    expect((await refused(a.teacher, 'get_student_overview', { studentId: a.students[2] }))?.code).toBe('NOT_FOUND');
    expect(await use(a.teacher, 'get_student_overview', { studentId: a.students[0] })).toMatchObject({ notAvailable: ['fees', 'transport'] });
  });
  it('loses a tool as soon as the role is taken away', async () => {
    const who = await signIn(a.school, ['accountant']);
    expect((await use(who, 'search_records', { dataset: 'invoices' })).total).toBe(3);
    const staff = await runAsSchool(a.school.id, () => Role.findOne({ where: { code: 'staff' } }));
    await UserRole.update({ roleId: staff!.id }, { where: { userId: who.user.id } });
    expect((await refused(who, 'search_records', { dataset: 'invoices' }))?.code).toBe('INVALID_INPUT');
  });
});

describe('correct answers', () => {
  it('adds money exactly, in total and for each group', async () => {
    const out = await use(admin, 'summarize_records', { dataset: 'invoices', measures: [{ field: 'balance', measure: 'sum' }, { field: 'total', measure: 'average' }], groupBy: 'className' });
    expect(out.total).toEqual({ count: 3, sum_balance: '3200.30', average_total: '1233.43' });
    expect(out.groups).toEqual([{ className: 'Class 8', count: 2, sum_balance: '2500.30', average_total: '1500.15' }, { className: 'Class 9', count: 1, sum_balance: '700.00', average_total: '700.00' }]);
  });
  it('groups dates by month and says when there are more groups', async () => {
    const months = await use(admin, 'summarize_records', { dataset: 'invoices', groupBy: 'dueOn:month' });
    expect(months.groups).toEqual([{ dueOnMonth: '2099-06', count: 1 }, { dueOnMonth: '2099-05', count: 2 }]);
    expect(await use(admin, 'summarize_records', { dataset: 'invoices', groupBy: 'dueOn', limit: 1 })).toMatchObject({ groups: [{ dueOn: '2099-06-01', count: 1 }], moreGroups: true });
  });
  it('returns zero, not nothing, when no record matches', async () => {
    const out = await use(admin, 'summarize_records', { dataset: 'invoices', search: 'nobody', measures: [{ field: 'balance', measure: 'sum' }, { field: 'balance', measure: 'max' }] });
    expect(out).toMatchObject({ total: { count: 0, sum_balance: '0.00', max_balance: null }, note: expect.stringContaining('No records match') });
  });
  it('filters by status and treats an unknown status as a mistake', async () => {
    const by = (value: unknown, operator = 'equals') => ({ dataset: 'student_attendance', filters: [{ field: 'status', operator, value }] });
    expect((await use(admin, 'search_records', by('absent'))).records).toMatchObject([{ fullName: 'Bala Alpha', studentId: a.students[1] }]);
    expect((await use(admin, 'search_records', by(['absent', 'late'], 'in'))).total).toBe(2);
    expect((await refused(admin, 'search_records', by('Absent')))?.message).toContain('present');
  });
  it('gives the total even when fewer records are listed', async () => {
    expect(await use(admin, 'search_records', { dataset: 'students', limit: 1, fields: ['fullName'] })).toEqual({ total: 3, listed: 1, page: 1, records: [{ id: a.students[0], fullName: 'Asha Alpha', sectionId: a.sections[0] }] });
  });
  it('puts one student together without private fields', async () => {
    const out = await use(a.parent, 'get_student_overview', { studentId: a.students[0] });
    expect(out).toMatchObject({ student: { fullName: 'Asha Alpha', className: 'Class 8', sectionName: 'A' }, attendance: { total: 1, percent: 100 }, fees: { totals: { balance: '1000.10' }, unpaidInvoices: 1 }, results: [{ exam: 'Unit test 1', percentage: '81.00', subjects: [{ subject: 'Maths', marks: '81.00' }] }], transport: [], notAvailable: [] });
    for (const text of [out, await use(admin, 'get_student_overview', { studentId: a.students[1] }), await use(a.teacher, 'get_details', { kind: 'homework', id: a.homework })]) expect(JSON.stringify(text)).not.toMatch(/PRIVATE|2012-02-03|43210/);
  });
  it('opens homework, exams and invoices', async () => {
    expect(await use(a.teacher, 'get_details', { kind: 'homework', id: a.homework })).toMatchObject({ instructions: 'Solve page 4', students: 2, handedIn: 1, notHandedIn: 1 });
    expect(await use(a.student, 'get_details', { kind: 'exam', id: a.exam })).toMatchObject({ name: 'Unit test 1', papers: [{ className: 'Class 8', subject: 'Maths', date: '2026-07-01' }] });
    expect(await use(a.parent, 'get_details', { kind: 'invoice', id: a.invoice })).toMatchObject({ invoiceNumber: 'INV0', balance: '1000.10', student: 'Asha Alpha' });
  });
  it('finds the timetable that belongs to the user', async () => {
    for (const who of [a.parent, a.student, a.teacher]) expect((await use(who, 'get_timetable')).timetables).toMatchObject([{ lessons: [{ day: 'Monday', period: 'First', subject: 'Maths', className: 'Class 8' }] }]);
    expect((await use(admin, 'get_timetable')).note).toBeDefined();
  });
  it('opens the own record of a student or an only child without an id', async () => {
    for (const who of [a.student, a.parent]) expect((await use(who, 'get_student_overview')).student.id).toBe(a.students[0]);
    expect(await refused(a.teacher, 'get_student_overview', {})).toMatchObject({ code: 'INVALID_INPUT' });
    expect(await refused(a.student, 'get_student_overview', { studentId: a.students[1] })).toMatchObject({ code: 'NOT_FOUND' });
    const parent = await signIn(a.school, ['parent'], 'parent');
    expect(await use(parent, 'get_student_overview')).toMatchObject({ note: 'No student is linked to this user.' });
    await runAsSchool(a.school.id, async () => {
      const row = await Parent.create({ name: 'Two children', phone: '+91 9000000001', userId: parent.user.id });
      for (const studentId of a.students.slice(0, 2)) await StudentParent.create({ studentId, parentId: row.id, relation: 'father' });
    });
    expect((await use(parent, 'get_student_overview')).children.map((c: Loose) => c.id).sort()).toEqual(a.students.slice(0, 2).sort());
  });
  it.each(roleTemplates.map((t) => t.code))('every tool without required input works for %s', async (role) => {
    const who = await signIn(a.school, [role], typeOf(role));
    for (const { name, inputSchema } of toolsFor(await authOf(who))) {
      expect(inputSchema).toMatchObject({ type: 'object' });
      // The limits are not in the description, so this shows that they still hold.
      expect(await refused(who, name, { unexpected: true }), name).toMatchObject({ code: 'INVALID_INPUT' });
      if (!(inputSchema.required as string[] | undefined)?.length) await use(who, name);
    }
    for (const type of ['academic', 'financial', 'administrative'])
      expect([type, (await runTool(await authOf(who), 'get_report', { type })).ok]).toEqual([type, (await who.get(`/reports/${type}`)).status === 200]);
  });
  it('answers mistakes in words and keeps details out', async () => {
    expect(await refused(admin, 'drop_tables', {})).toMatchObject({ code: 'NOT_AVAILABLE' });
    expect(await refused(admin, 'constructor', {})).toMatchObject({ code: 'NOT_AVAILABLE' });
    expect(await refused(admin, 'search_records', { dataset: 'students', limit: 5000 })).toMatchObject({ code: 'INVALID_INPUT' });
    expect(await refused(admin, 'search_records', { dataset: 'students', schoolId: b.school.id })).toMatchObject({ code: 'INVALID_INPUT' });
  });
});
