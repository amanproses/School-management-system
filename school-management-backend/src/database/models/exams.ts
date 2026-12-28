import { c, defineModel } from '../define.ts';
import { AcademicSession, Room, SchoolClass, Section, Subject } from './academic.ts';
import { User } from './core.ts';
import { Student } from './people.ts';

const required = { tenancy: 'required' } as const;
export const EXAM_STATUS = ['draft', 'marks_entry', 'published'] as const;
export const SHEET_STATUS = ['open', 'submitted', 'returned', 'approved'] as const;
/** Exempt papers count neither for nor against the student. */
export const MARK_STATUS = ['present', 'absent', 'exempt'] as const;
export interface GradeBand { grade: string; from: number; remark: string | null }
export interface ReportLine { subject: string; code: string; maxMarks: string; passMarks: string; status: (typeof MARK_STATUS)[number]; marks: string | null; grade: string | null; passed: boolean | null; remark: string | null }
export interface ReportContent { exam: string; session: string; student: string; admissionNumber: string; className: string; section: string; rollNumber: string | null; lines: ReportLine[] }

export const ExamType = defineModel('ExamType', 'exam_types', { name: c.str(80), description: c.opt(c.str(255)), isActive: c.bool(true) }, required);
export const GradeScale = defineModel('GradeScale', 'grade_scales', { name: c.str(80), bands: c.json<GradeBand[]>(), isDefault: c.bool() }, required);
export const Examination = defineModel('Examination', 'examinations', { sessionId: c.ref(), examTypeId: c.ref(), gradeScaleId: c.ref(), name: c.str(120), startsOn: c.date(), endsOn: c.date(), status: c.oneOf(EXAM_STATUS, 'draft'), publishedAt: c.opt(c.at()), publishedBy: c.opt(c.ref()) }, required);
export const ExaminationClass = defineModel('ExaminationClass', 'examination_classes', { examinationId: c.ref(), classId: c.ref() }, required);
export const ExamPaper = defineModel('ExamPaper', 'examination_subjects', { examinationId: c.ref(), classId: c.ref(), subjectId: c.ref(), date: c.date(), startsAt: c.time(), endsAt: c.time(), roomId: c.opt(c.ref()), maxMarks: c.dec(6, 2), passMarks: c.dec(6, 2) }, required);
export const MarkSheet = defineModel('MarkSheet', 'mark_sheets', { examinationId: c.ref(), paperId: c.ref(), sessionId: c.ref(), sectionId: c.ref(), subjectId: c.ref(), status: c.oneOf(SHEET_STATUS, 'open'), submittedBy: c.opt(c.ref()), submittedAt: c.opt(c.at()), reviewedBy: c.opt(c.ref()), reviewedAt: c.opt(c.at()), reviewNote: c.opt(c.str(500)) }, required);
export const StudentMark = defineModel('StudentMark', 'student_marks', { paperId: c.ref(), studentId: c.ref(), status: c.oneOf(MARK_STATUS, 'present'), marks: c.opt(c.dec(6, 2)), remark: c.opt(c.str(255)), enteredBy: c.opt(c.ref()) }, required);
export const MarkCorrection = defineModel('MarkCorrection', 'mark_corrections', { markId: c.ref(), fromStatus: c.oneOf(MARK_STATUS), fromMarks: c.opt(c.dec(6, 2)), toStatus: c.oneOf(MARK_STATUS), toMarks: c.opt(c.dec(6, 2)), reason: c.str(500), correctedBy: c.ref() }, { tenancy: 'required', updatedAt: false });
export const ReportCard = defineModel('ReportCard', 'report_cards', { examinationId: c.ref(), studentId: c.ref(), classId: c.ref(), sectionId: c.ref(), version: c.int(), isCurrent: c.bool(true), total: c.dec(8, 2), maxTotal: c.dec(8, 2), percentage: c.dec(5, 2), grade: c.str(20), result: c.oneOf(['pass', 'fail']), content: c.json<ReportContent>() }, required);

Examination.belongsTo(AcademicSession, { as: 'session', foreignKey: 'sessionId' });
Examination.belongsTo(ExamType, { as: 'type', foreignKey: 'examTypeId' });
Examination.belongsTo(GradeScale, { as: 'gradeScale', foreignKey: 'gradeScaleId' });
Examination.hasMany(ExaminationClass, { as: 'classes', foreignKey: 'examinationId' });
ExaminationClass.belongsTo(SchoolClass, { as: 'class', foreignKey: 'classId' });
ExamPaper.belongsTo(Subject, { as: 'subject', foreignKey: 'subjectId' });
ExamPaper.belongsTo(Room, { as: 'room', foreignKey: 'roomId' });
MarkSheet.belongsTo(Examination, { as: 'exam', foreignKey: 'examinationId' });
MarkSheet.belongsTo(ExamPaper, { as: 'paper', foreignKey: 'paperId' });
MarkSheet.belongsTo(Section, { as: 'section', foreignKey: 'sectionId' });
MarkSheet.belongsTo(Subject, { as: 'subject', foreignKey: 'subjectId' });
MarkCorrection.belongsTo(User, { as: 'user', foreignKey: 'correctedBy' });
StudentMark.hasMany(MarkCorrection, { as: 'corrections', foreignKey: 'markId' });
ReportCard.belongsTo(Examination, { as: 'exam', foreignKey: 'examinationId' });
ReportCard.belongsTo(Student, { as: 'student', foreignKey: 'studentId' });
ReportCard.belongsTo(SchoolClass, { as: 'class', foreignKey: 'classId' });
ReportCard.belongsTo(Section, { as: 'section', foreignKey: 'sectionId' });
