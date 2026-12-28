import type { Response } from 'express';
import PDFDocument from 'pdfkit';
import { Op, type WhereOptions } from 'sequelize';
import { z } from 'zod';
import { inTransaction } from '../../database/connection.ts';
import { AcademicSession, Examination, ExamPaper, GradeScale, MarkCorrection, MarkSheet, ReportCard, School, SchoolClass, Section, Student, StudentEnrollment, StudentMark, Subject, User } from '../../database/models/index.ts';
import type { GradeBand, ReportLine } from '../../database/models/exams.ts';
import { audit } from '../../shared/audit.ts';
import type { AuthContext } from '../../shared/auth-context.ts';
import { requireSchoolId } from '../../shared/context.ts';
import { found, unprocessable } from '../../shared/errors.ts';
import { endPdf, pdfFonts } from '../../shared/grid/export.ts';
import { Decimal } from '../../shared/money.ts';
import { findStudent, isPortal, ownedByStudentScope } from '../students/student-scope.ts';
import { markFields, validMark } from './marks.service.ts';

export const gradeOf = (percentage: Decimal.Value, bands: GradeBand[]) => [...bands].sort((a, b) => b.from - a.from).find((b) => new Decimal(percentage).gte(b.from))?.grade ?? '–';

interface Paper { subject: string; code: string; maxMarks: string; passMarks: string }
interface Mark { status: 'present' | 'absent' | 'exempt'; marks: string | null; remark: string | null }
/** Works out one report card. An absent paper scores zero and is failed. An exempt paper is left out of the total. */
export function calculate(papers: { paper: Paper; mark: Mark }[], bands: GradeBand[]) {
  let [total, max] = [new Decimal(0), new Decimal(0)];
  const lines: ReportLine[] = papers.map(({ paper: p, mark }) => {
    const line = { subject: p.subject, code: p.code, maxMarks: p.maxMarks, passMarks: p.passMarks, status: mark.status, marks: mark.marks, remark: mark.remark };
    if (mark.status === 'exempt') return { ...line, grade: null, passed: null };
    const got = new Decimal(mark.marks ?? 0);
    total = total.plus(got);
    max = max.plus(p.maxMarks);
    return { ...line, grade: mark.status === 'absent' ? null : gradeOf(got.div(p.maxMarks).times(100), bands), passed: mark.status === 'present' && got.gte(p.passMarks) };
  });
  const percentage = max.isZero() ? new Decimal(0) : total.div(max).times(100).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  return { lines, total: total.toFixed(2), maxTotal: max.toFixed(2), percentage: percentage.toFixed(2), grade: gradeOf(percentage, bands), result: lines.some((l) => l.passed === false) ? ('fail' as const) : ('pass' as const) };
}

/** Everything needed to write the report cards of an examination. */
async function gather(exam: InstanceType<typeof Examination>, studentId?: string) {
  const [papers, scale, session] = await Promise.all([ExamPaper.findAll({ where: { examinationId: exam.id }, include: [{ association: 'subject' }], order: [['date', 'ASC'], ['startsAt', 'ASC']] }), GradeScale.findByPk(exam.gradeScaleId), AcademicSession.findByPk(exam.sessionId)]);
  const marks = await StudentMark.findAll({ where: { paperId: papers.map((p) => p.id), ...(studentId ? { studentId } : {}) } });
  const byKey = new Map(marks.map((m) => [`${m.studentId}:${m.paperId}`, m]));
  const names = (p: (typeof papers)[number]) => (p as unknown as { subject: InstanceType<typeof Subject> }).subject;
  return {
    papers, session: found(session).name, names,
    of: (student: string, classId: string) => papers.filter((p) => p.classId === classId).map((p) => ({ paper: { subject: names(p).name, code: names(p).code, maxMarks: p.maxMarks, passMarks: p.passMarks }, mark: byKey.get(`${student}:${p.id}`) })),
    bands: found(scale).bands,
  };
}

/** Writes a report card for every student. From here on marks change only through a correction. */
export const publish = (userId: string, id: string) =>
  inTransaction(async () => {
    const exam = found(await Examination.findByPk(id, { lock: true }), 'Examination');
    if (exam.status === 'published') throw unprocessable('These results are already published');
    if (exam.status === 'draft') throw unprocessable('Open the examination for marks first');
    const sheets = await MarkSheet.findAll({ where: { examinationId: id }, lock: true });
    const waiting = sheets.filter((s) => s.status !== 'approved').length;
    if (waiting) throw unprocessable(`${waiting} mark sheet${waiting === 1 ? ' is' : 's are'} not approved yet`);
    const data = await gather(exam);
    const classIds = [...new Set(data.papers.map((p) => p.classId))];
    const enrollments = await StudentEnrollment.findAll({ where: { sessionId: exam.sessionId, classId: classIds, status: 'active' } });
    if (!enrollments.length) throw unprocessable('There are no students in these classes');
    const [students, classes, sections] = await Promise.all([Student.findAll({ where: { id: enrollments.map((e) => e.studentId) } }), SchoolClass.findAll({ where: { id: classIds } }), Section.findAll({ where: { id: [...new Set(enrollments.map((e) => e.sectionId))] } })]);
    const by = <T extends { id: string }>(rows: T[]) => new Map(rows.map((r) => [r.id, r]));
    const [student, cls, section] = [by(students), by(classes), by(sections)];
    const cards = enrollments.filter((e) => student.has(e.studentId)).map((e) => {
      const [who, place, group] = [student.get(e.studentId)!, cls.get(e.classId)!, section.get(e.sectionId)!];
      const rows = data.of(e.studentId, e.classId);
      const gap = rows.find((r) => !r.mark);
      // A student who joined after the sheet was approved has no marks yet.
      if (gap) throw unprocessable(`${who.fullName} (${place.name} ${group.name}) has no marks in ${gap.paper.subject}. Return that sheet and complete it.`);
      const { lines, ...figures } = calculate(rows as { paper: Paper; mark: Mark }[], data.bands);
      return { ...figures, examinationId: id, studentId: who.id, classId: place.id, sectionId: group.id, version: 1, content: { exam: exam.name, session: data.session, student: who.fullName, admissionNumber: who.admissionNumber, className: place.name, section: group.name, rollNumber: e.rollNumber, lines } };
    });
    await ReportCard.bulkCreate(cards);
    await exam.update({ status: 'published', publishedAt: new Date(), publishedBy: userId });
    await audit({ action: 'exam.publish', entityType: 'examination', entityId: id, summary: `${exam.name}, ${cards.length} report cards` });
    return { reportCards: cards.length };
  });

export const correctionSchema = z.object({ ...markFields, reason: z.string().trim().min(3, 'Give a reason').max(500) });
/** Changes one published mark. The old mark is kept in the history and the student gets a new version of the report card. */
export const correct = (auth: AuthContext, markId: string, { reason, ...input }: z.output<typeof correctionSchema>) =>
  inTransaction(async () => {
    const paper = found(await ExamPaper.findByPk(found(await StudentMark.findByPk(markId), 'Mark').paperId));
    const exam = found(await Examination.findByPk(paper.examinationId, { lock: true }));
    if (exam.status !== 'published') throw unprocessable('Results are not published yet. Return the mark sheet to change marks.');
    const mark = found(await StudentMark.findByPk(markId, { lock: true }), 'Mark');
    const card = found(await ReportCard.findOne({ where: { examinationId: exam.id, studentId: mark.studentId, isCurrent: true }, lock: true }), 'Report card');
    const values = validMark(input, paper.maxMarks);
    const before = mark.get({ plain: true });
    if (before.status === values.status && Number(before.marks ?? -1) === Number(values.marks ?? -1) && before.remark === values.remark) throw unprocessable('Nothing was changed');
    await mark.update(values);
    await MarkCorrection.create({ markId, fromStatus: before.status, fromMarks: before.marks, toStatus: values.status, toMarks: values.marks, reason, correctedBy: auth.userId });
    // Only this subject's line is replaced. Names, maximums and other lines stay as they were published.
    const data = await gather(exam, mark.studentId);
    const subject = data.names(data.papers.find((p) => p.id === paper.id)!);
    const line = card.content.lines.find((l) => l.code === subject.code) ?? found(card.content.lines.find((l) => l.subject === subject.name), 'Subject');
    const rows = card.content.lines.map((l) => ({ paper: l, mark: l === line ? values : l }));
    const { lines, ...figures } = calculate(rows, data.bands);
    await card.update({ isCurrent: false });
    const next = await ReportCard.create({ ...figures, examinationId: exam.id, studentId: card.studentId, classId: card.classId, sectionId: card.sectionId, version: card.version + 1, content: { ...card.content, lines } });
    await audit({ action: 'marks.correct', entityType: 'student_mark', entityId: markId, summary: `${card.content.student}, ${exam.name}, ${subject.name}: ${reason}`, before, after: mark.get({ plain: true }) });
    return next;
  });

/** Report cards exist only for published results, so nothing earlier can be seen here. */
export async function cardScope(auth: AuthContext): Promise<WhereOptions> {
  return { [Op.and]: [{ isCurrent: true }, ...[await ownedByStudentScope(auth)].filter(Boolean)] } as WhereOptions;
}
async function findCard(auth: AuthContext, id: string) {
  const card = found(await ReportCard.findByPk(id), 'Report card');
  await findStudent(auth, card.studentId);
  // Families see the version that is valid now.
  if (isPortal(auth) && !card.isCurrent) return found(await ReportCard.findOne({ where: { examinationId: card.examinationId, studentId: card.studentId, isCurrent: true } }), 'Report card');
  return card;
}
export async function cardDetail(auth: AuthContext, id: string) {
  const card = await findCard(auth, id);
  if (isPortal(auth)) return { ...card.get({ plain: true }), versions: [], corrections: [] };
  const papers = await ExamPaper.findAll({ where: { examinationId: card.examinationId, classId: card.classId }, include: [{ association: 'subject' }] });
  const [versions, marks] = await Promise.all([
    ReportCard.findAll({ attributes: ['id', 'version', 'percentage', 'grade', 'result', 'isCurrent', 'createdAt'], where: { examinationId: card.examinationId, studentId: card.studentId }, order: [['version', 'DESC']] }),
    StudentMark.findAll({ where: { studentId: card.studentId, paperId: papers.map((p) => p.id) }, include: [{ association: 'corrections', include: [{ model: User, as: 'user', attributes: ['name'] }] }] }),
  ]);
  const code = new Map(papers.map((p) => [p.id, (p as unknown as { subject: InstanceType<typeof Subject> }).subject]));
  const corrections = marks.flatMap((m) => (m as unknown as { corrections: InstanceType<typeof MarkCorrection>[] }).corrections.map((x) => ({ ...x.get({ plain: true }), subject: code.get(m.paperId)!.name })));
  return { ...card.get({ plain: true }), marks: marks.map((m) => ({ id: m.id, code: code.get(m.paperId)!.code })), versions, corrections };
}
export async function studentResults(auth: AuthContext, studentId: string) {
  await findStudent(auth, studentId);
  return ReportCard.findAll({ where: { studentId, isCurrent: true }, order: [['createdAt', 'DESC']] });
}

export async function sendReportCard(auth: AuthContext, id: string, res: Response) {
  const card = await findCard(auth, id);
  const [school, exam] = [found(await School.findByPk(requireSchoolId('report card'))), found(await Examination.findByPk(card.examinationId))];
  const { content: v } = card;
  res.type('application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="report-card-${v.admissionNumber.replace(/[^\w-]/g, '_')}.pdf"`);
  res.setHeader('Cache-Control', 'private, no-store');
  const doc = new PDFDocument({ size: 'A4', margin: 48, info: { Title: `Report card, ${v.student}` } });
  doc.pipe(res);
  const [left, right] = [48, doc.page.width - 48];
  const font = (bold: boolean, size: number, color: string) => doc.font(bold ? pdfFonts.bold : pdfFonts.regular).fontSize(size).fillColor(color);
  const rule = () => { doc.moveTo(left, doc.y).lineTo(right, doc.y).lineWidth(0.5).strokeColor('#E2E8F0').stroke(); doc.y += 7; };
  font(true, 16, '#172554').text(school.name, { align: 'center' });
  font(false, 8.5, '#64748B').text([school.addressLine, school.city, school.state, school.postalCode].filter(Boolean).join(', '), { align: 'center' }).moveDown();
  font(true, 12, '#0F172A').text(`Report card: ${v.exam}`, { align: 'center' }).moveDown();
  const facts = [['Student', v.student], ['Admission number', v.admissionNumber], ['Class', `${v.className}, section ${v.section}`], ['Session', v.session], ['Roll number', v.rollNumber ?? '–'], ['Published', exam.publishedAt!.toISOString().slice(0, 10).split('-').reverse().join('-')]] as const;
  for (let i = 0; i < facts.length; i += 2) {
    const y = doc.y;
    for (const [k, fact] of facts.slice(i, i + 2).entries()) {
      font(false, 8, '#64748B').text(fact[0], left + k * 250, y, { width: 240 });
      font(false, 10, '#0F172A').text(fact[1], left + k * 250, y + 11, { width: 240 });
    }
    doc.y = Math.max(doc.y, y + 26) + 6;
  }
  doc.moveDown(0.5);
  const cols = [[left, 190], [240, 60], [302, 60], [364, 60], [426, 50], [478, 70]] as const;
  const row = (cells: string[], bold = false) => {
    if (doc.y > doc.page.height - 110) doc.addPage();
    const y = doc.y;
    font(bold, 9, '#0F172A');
    let end = y;
    cells.forEach((cell, i) => { doc.text(cell, cols[i]![0], y, { width: cols[i]![1], align: i && i < 4 ? 'right' : i ? 'center' : 'left' }); end = Math.max(end, doc.y); });
    doc.y = end + 5;
    rule();
  };
  row(['Subject', 'Maximum', 'To pass', 'Marks', 'Grade', 'Result'], true);
  const n = (value: string) => String(Number(value));
  for (const l of v.lines) row([l.subject, n(l.maxMarks), n(l.passMarks), l.status === 'present' ? n(l.marks!) : l.status === 'absent' ? 'Absent' : 'Exempt', l.grade ?? '–', l.passed === null ? '–' : l.passed ? 'Pass' : 'Fail']);
  row(['Total', n(card.maxTotal), '', n(card.total), card.grade, card.result === 'pass' ? 'Pass' : 'Fail'], true);
  font(true, 11, '#0F172A').text(`Percentage: ${n(card.percentage)}%`, left).moveDown(4);
  const y = doc.y;
  font(false, 9, '#64748B').text('Class teacher', left, y).text('Principal', right - 150, y, { width: 150, align: 'right' });
  if (card.version > 1) font(false, 8, '#64748B').text(`Version ${card.version}. It replaces earlier versions.`, left, y + 30);
  await endPdf(doc, res);
}
