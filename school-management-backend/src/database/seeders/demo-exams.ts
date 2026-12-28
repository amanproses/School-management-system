import { create, open, setPapers } from '../../modules/exams/exams.service.ts';
import { publish } from '../../modules/exams/results.service.ts';
import { AcademicSession, ClassSubject, Examination, ExamPaper, ExamType, MarkSheet, SchoolClass, StudentEnrollment, StudentMark, User } from '../models/index.ts';

const shift = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
/** One published examination, one waiting for marks. Runs once for each school. */
export async function seedDemoExams() {
  const session = await AcademicSession.findOne({ where: { isCurrent: true } });
  const principal = await User.findOne({ where: { name: 'Demo Principal' } });
  if (!session || !principal || (await Examination.count()) > 0) return false;
  const enrollments = await StudentEnrollment.findAll({ where: { sessionId: session.id, status: 'active' } });
  const classes = (await SchoolClass.findAll({ where: { code: ['C1', 'C2', 'C3', 'C4', 'C5'] }, order: [['sortOrder', 'ASC']] })).filter((c) => enrollments.some((e) => e.classId === c.id));
  const subjects = await ClassSubject.findAll({ where: { classId: classes.map((c) => c.id) }, order: [['createdAt', 'ASC']] });
  if (!classes.length || classes.some((c) => !subjects.some((s) => s.classId === c.id))) return false;
  const [unit, term] = [await ExamType.create({ name: 'Unit test', description: 'Short test in each subject' }), await ExamType.create({ name: 'Term examination' })];
  for (const [name, type, from, max] of [['Unit Test 1', unit, -60, 50], ['Half-yearly Examination', term, -12, 100]] as const) {
    const exam = await create({ sessionId: session.id, name, examTypeId: type.id, gradeScaleId: null, startsOn: shift(from), endsOn: shift(from + 9), classIds: classes.map((c) => c.id) });
    for (const c of classes) await setPapers(exam.id, { classId: c.id, papers: subjects.filter((s) => s.classId === c.id).slice(0, 10).map((s, i) => ({ subjectId: s.subjectId, date: shift(from + i), startsAt: '09:00:00', endsAt: max === 50 ? '10:00:00' : '12:00:00', roomId: null, maxMarks: String(max), passMarks: max === 50 ? '17' : '33' })) });
    await open(exam.id);
    if (type !== unit) continue;
    const papers = await ExamPaper.findAll({ where: { examinationId: exam.id } });
    await StudentMark.bulkCreate(papers.flatMap((p, k) => enrollments.filter((e) => e.classId === p.classId).map((e, i) => (i * 7 + k) % 43 === 5 ? { paperId: p.id, studentId: e.studentId, status: 'absent' as const } : { paperId: p.id, studentId: e.studentId, marks: String(20 + ((i * 11 + k * 7) % 30)) })));
    await MarkSheet.update({ status: 'approved', submittedAt: new Date(), reviewedAt: new Date(), reviewedBy: principal.id }, { where: { examinationId: exam.id } });
    await publish(principal.id, exam.id);
  }
  return true;
}
