import { beforeAll, describe, expect, it } from 'vitest';
import { AcademicSession, ClassSubject, Employee, MarkCorrection, Parent, ReportCard, SchoolClass, Section, Student, StudentEnrollment, StudentParent, Subject, TeacherAssignment } from '../../src/database/models/index.ts';
import { calculate, gradeOf } from '../../src/modules/exams/results.service.ts';
import { runAsSchool } from '../../src/shared/context.ts';
import { makeSchool, signIn, type TestSchool } from '../helpers/factory.ts';

type Session = Awaited<ReturnType<typeof signIn>>;
let school: TestSchool, admin: Session, vice: Session, teacher: Session, parent: Session, pupil: Session;
let session: string, cls: string, section: string, other: string, english: string, maths: string, type: string, kids: string[];
const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const ok = async <T = Record<string, never>>(r: PromiseLike<{ status: number; body: { data: unknown; error?: unknown } }>) => { const res = await r; expect([res.status < 300, res.body.error]).toEqual([true, undefined]); return res.body.data as T; };
const bands = [{ grade: 'A', from: 80, remark: null }, { grade: 'B', from: 40, remark: null }, { grade: 'C', from: 0, remark: null }];
const paper = (subjectId: string, over: object = {}) => ({ subjectId, date: day(1), startsAt: '09:00', endsAt: '10:00', maxMarks: '50', passMarks: '20', ...over });
const addStudent = async (n: number, sectionId = section) => { const s = await Student.create({ firstName: `Kid ${n}`, fullName: `Kid ${n}`, admissionNumber: `K${n}`, admittedOn: day(-60) }); const e = await StudentEnrollment.create({ studentId: s.id, sessionId: session, classId: cls, sectionId, enrolledOn: day(-60) }); await s.update({ currentEnrollmentId: e.id }); return s.id; };
interface Sheet { id: string; subjectName: string; sectionName: string; status: string }
const sheetsOf = async (who: Session, exam: string) => (await ok<(Sheet & { examinationId: string })[]>(who.get('/exams/sheets?pageSize=100'))).filter((s) => s.examinationId === exam);
const rows = (list: (string | null)[]) => kids.map((studentId, i) => ({ studentId, status: list[i] === null ? 'absent' : list[i] === 'x' ? 'exempt' : 'present', marks: list[i] === 'x' ? null : list[i] }));
let count = 0;
async function newExam(open = true) {
  const exam = await ok<{ id: string }>(admin.post('/exams', { sessionId: session, name: `Exam ${++count}`, examTypeId: type, startsOn: day(0), endsOn: day(5), classIds: [cls] }));
  await ok(admin.put(`/exams/${exam.id}/papers`, { classId: cls, papers: [paper(english), paper(maths, { startsAt: '10:00', endsAt: '11:00', maxMarks: '100', passMarks: '33' })] }));
  if (open) await ok(admin.post(`/exams/${exam.id}/open`));
  return exam.id;
}
beforeAll(async () => {
  school = await makeSchool();
  [admin, vice, teacher, parent, pupil] = [await signIn(school, ['school_admin']), await signIn(school, ['vice_principal']), await signIn(school, ['teacher']), await signIn(school, ['parent'], 'parent'), await signIn(school, ['student'], 'student')];
  await runAsSchool(school.id, async () => {
    session = (await AcademicSession.create({ name: 'Now', startsOn: day(-100), endsOn: day(200), isCurrent: true })).id;
    cls = (await SchoolClass.create({ name: 'Class 1', code: 'C1' })).id;
    [section, other] = [(await Section.create({ classId: cls, name: 'A' })).id, (await Section.create({ classId: cls, name: 'B' })).id];
    [english, maths] = [(await Subject.create({ name: 'English', code: 'ENG' })).id, (await Subject.create({ name: 'Maths', code: 'MAT' })).id];
    await ClassSubject.bulkCreate([{ classId: cls, subjectId: english }, { classId: cls, subjectId: maths }]);
    kids = [await addStudent(1), await addStudent(2), await addStudent(3)];
    await Student.update({ userId: pupil.user.id }, { where: { id: kids[0]! } });
    const p = await Parent.create({ name: 'P', phone: '+91 9000000001', userId: parent.user.id });
    await StudentParent.create({ studentId: kids[0]!, parentId: p.id, relation: 'mother' });
    const e = await Employee.create({ firstName: 'T', fullName: 'T', employeeCode: 'E1', phone: '+91 9000000003', joinedOn: day(-90), qualifications: [], isTeacher: true, userId: teacher.user.id });
    await TeacherAssignment.create({ sessionId: session, sectionId: section, subjectId: english, employeeId: e.id });
  });
  type = (await ok<{ id: string }>(admin.post('/exams/types', { name: 'Unit test' }))).id;
  await ok(admin.post('/exams/grade-scales', { name: 'ABC', bands, isDefault: true }));
});

it('calculates totals, grades and the result', () => {
  const p = (maxMarks: string, passMarks: string) => ({ subject: 'S', code: 'S', maxMarks, passMarks });
  const m = (status: 'present' | 'absent' | 'exempt', marks: string | null = null) => ({ status, marks, remark: null });
  expect(calculate([{ paper: p('50', '20'), mark: m('present', '40') }, { paper: p('100', '33'), mark: m('present', '33') }], bands)).toMatchObject({ total: '73.00', maxTotal: '150.00', percentage: '48.67', grade: 'B', result: 'pass' });
  expect(calculate([{ paper: p('50', '20'), mark: m('present', '50') }, { paper: p('50', '20'), mark: m('absent') }], bands)).toMatchObject({ percentage: '50.00', result: 'fail' });
  expect(calculate([{ paper: p('50', '20'), mark: m('present', '50') }, { paper: p('50', '20'), mark: m('exempt') }], bands)).toMatchObject({ maxTotal: '50.00', percentage: '100.00', result: 'pass' });
  expect([gradeOf('79.99', bands), gradeOf(80, bands)]).toEqual(['B', 'A']);
});
describe('setting up', () => {
  it('checks papers, and keeps marks fixed once entry is open', async () => {
    const id = await newExam(false);
    const put = (...papers: object[]) => admin.put(`/exams/${id}/papers`, { classId: cls, papers });
    expect((await put(paper(english), paper(maths, { startsAt: '09:30' }))).body.error.message).toContain('overlap');
    expect((await put(paper(english, { date: day(9) }))).status).toBe(422);
    expect((await put(paper(english, { passMarks: '51' }))).status).toBe(400);
    expect((await put(paper(crypto.randomUUID()))).status).toBe(422);
    expect((await parent.get(`/exams/${id}`)).status).toBe(404);
    expect((await teacher.post(`/exams/${id}/open`)).status).toBe(403);
    await ok(admin.post(`/exams/${id}/open`));
    expect((await put(paper(english), paper(maths, { startsAt: '11:00', endsAt: '12:00', maxMarks: '80' }))).status).toBe(422);
    await ok(put(paper(english), paper(maths, { startsAt: '11:00', endsAt: '12:00', maxMarks: '100', passMarks: '33' })));
    expect((await admin.delete(`/exams/${id}`)).status).toBe(422);
    const seen = await ok<{ papers: unknown[]; progress: unknown }>(parent.get(`/exams/${id}`));
    expect([seen.papers.length, seen.progress]).toEqual([2, null]);
  });
  it('rejects a scale that leaves marks without a grade', async () => {
    expect((await admin.post('/exams/grade-scales', { name: 'Gap', bands: bands.slice(0, 2) })).status).toBe(400);
  });
});
describe('marks and results', () => {
  it('go from the teacher through review to publication, and change only by correction', async () => {
    const id = await newExam();
    const [mine, ...rest] = await sheetsOf(teacher, id);
    expect([mine!.subjectName, rest.length]).toEqual(['English', 0]);
    const all = await sheetsOf(admin, id);
    const mathsSheet = all.find((s) => s.subjectName === 'Maths')!;
    expect(all.length).toBe(2);
    const save = (who: Session, sheet: string, list: (string | null)[], submit = false) => who.put(`/exams/sheets/${sheet}/marks`, { marks: rows(list).slice(0, list.length), submit });
    expect((await save(teacher, mathsSheet.id, ['5'])).status).toBe(404);
    expect((await save(teacher, mine!.id, ['50.5'])).body.error.message).toBe('Kid 1: not more than 50');
    await ok(save(teacher, mine!.id, ['40']));
    expect((await save(teacher, mine!.id, ['41'], true)).body.error.message).toBe('Marks are missing for Kid 2, Kid 3');
    await ok(save(teacher, mine!.id, ['40', '10', null], true));
    expect((await save(teacher, mine!.id, ['50'])).status).toBe(422);
    const review = (who: Session, sheet: string, status: string, note?: string) => who.post(`/exams/sheets/${sheet}/review`, { status, note });
    expect((await review(teacher, mine!.id, 'approved')).status).toBe(403);
    expect((await review(vice, mine!.id, 'returned')).status).toBe(400);
    await ok(review(vice, mine!.id, 'returned', 'Check Kid 2'));
    await ok(save(teacher, mine!.id, ['40', '20', null], true));
    await ok(review(vice, mine!.id, 'approved'));
    expect((await admin.post(`/exams/${id}/publish`)).body.error.message).toBe('1 mark sheet is not approved yet');
    await ok(save(admin, mathsSheet.id, ['80', '90', 'x'], true));
    await ok(review(vice, mathsSheet.id, 'approved'));
    expect((await vice.post(`/exams/${id}/publish`)).status).toBe(403);
    // Nothing is visible to the family before publication.
    expect(await ok(parent.get(`/exams/students/${kids[0]}`))).toEqual([]);
    const both = await Promise.all([admin.post(`/exams/${id}/publish`), admin.post(`/exams/${id}/publish`)]);
    expect(both.map((x) => x.status).sort()).toEqual([200, 422]);
    const [card] = await ok<{ id: string; percentage: string; grade: string; result: string; version: number }[]>(pupil.get(`/exams/students/${kids[0]}`));
    expect(card).toMatchObject({ percentage: '80.00', grade: 'A', result: 'pass', version: 1 });
    expect((await parent.get(`/exams/students/${kids[1]}`)).status).toBe(404);
    expect((await ok<unknown[]>(parent.get('/exams/report-cards'))).length).toBe(1);
    expect((await parent.get('/exams/sheets')).body.data).toEqual([]);
    const pdf = await parent.get(`/exams/report-cards/${card!.id}/pdf`);
    expect([pdf.status, (pdf.body as Buffer).subarray(0, 4).toString()]).toEqual([200, '%PDF']);

    expect((await save(admin, mathsSheet.id, ['1'])).status).toBe(422);
    expect((await review(vice, mathsSheet.id, 'returned', 'Again')).status).toBe(422);
    const { marks } = await ok<{ marks: { id: string; code: string }[] }>(admin.get(`/exams/report-cards/${card!.id}`));
    const mark = marks.find((m) => m.code === 'MAT')!.id;
    const fix = (who: Session, body: object) => who.post(`/exams/marks/${mark}/correct`, body);
    expect((await fix(teacher, { status: 'present', marks: '30', reason: 'Added wrongly' })).status).toBe(403);
    expect((await fix(admin, { status: 'present', marks: '30' })).status).toBe(400);
    expect((await fix(admin, { status: 'present', marks: '80', reason: 'Nothing' })).status).toBe(422);
    const next = await ok<{ id: string }>(fix(admin, { status: 'present', marks: '30', reason: 'Added wrongly' }));
    expect(next).toMatchObject({ version: 2, percentage: '46.67', result: 'fail', isCurrent: true });
    expect(await runAsSchool(school.id, () => MarkCorrection.findAll({ raw: true }))).toMatchObject([{ fromMarks: '80.00', toMarks: '30.00', reason: 'Added wrongly' }]);
    const old = await runAsSchool(school.id, () => ReportCard.findByPk(card!.id));
    expect([old!.percentage, old!.isCurrent]).toEqual(['80.00', false]);
    // An old link shows the family the valid version.
    expect(await ok(parent.get(`/exams/report-cards/${card!.id}`))).toMatchObject({ version: 2, corrections: [], versions: [] });
    expect(await ok(admin.get(`/exams/report-cards/${next.id}`))).toMatchObject({ versions: [{ version: 2 }, { version: 1 }], corrections: [{ subject: 'Maths' }] });
  });
  it('waits for a student who joined late, and for a new section', async () => {
    const id = await newExam();
    for (const s of await sheetsOf(admin, id)) { await ok(admin.put(`/exams/sheets/${s.id}/marks`, { marks: rows(['20', '20', '20']), submit: true })); await ok(admin.post(`/exams/sheets/${s.id}/review`, { status: 'approved' })); }
    await runAsSchool(school.id, () => addStudent(9, other));
    expect((await admin.post(`/exams/${id}/publish`)).body.error.message).toContain('Kid 9 (Class 1 B) has no marks in English');
    expect(await ok(admin.get(`/exams/${id}`))).toMatchObject({ missingSheets: 2 });
    expect(await ok(admin.post(`/exams/${id}/open`))).toEqual({ sheets: 2 });
  });
});
