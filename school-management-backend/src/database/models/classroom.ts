import { c, defineModel } from '../define.ts';
import { AcademicSession, Room, Section, Subject } from './academic.ts';
import { StoredFile, User } from './core.ts';
import { Employee, Student } from './people.ts';

const required = { tenancy: 'required' } as const;
export const ATTENDANCE = ['present', 'absent', 'late', 'half_day', 'leave'] as const;

export const StudentAttendance = defineModel('StudentAttendance', 'student_attendance', { studentId: c.ref(), sessionId: c.ref(), sectionId: c.ref(), date: c.date(), status: c.oneOf(ATTENDANCE), note: c.opt(c.str(255)), markedBy: c.opt(c.ref()) }, required);
export const AttendanceCorrection = defineModel('AttendanceCorrection', 'attendance_corrections', { attendanceId: c.ref(), fromStatus: c.oneOf(ATTENDANCE), toStatus: c.oneOf(ATTENDANCE), reason: c.str(500), correctedBy: c.ref() }, { tenancy: 'required', updatedAt: false });
export const TimetablePeriod = defineModel('TimetablePeriod', 'timetable_periods', { name: c.str(60), startsAt: c.time(), endsAt: c.time(), isBreak: c.bool() }, required);
/** Days run from 1 (Monday) to 7 (Sunday). */
export const TimetableEntry = defineModel('TimetableEntry', 'timetable_entries', { sessionId: c.ref(), sectionId: c.ref(), dayOfWeek: c.int(), periodId: c.ref(), subjectId: c.ref(), employeeId: c.ref(), roomId: c.opt(c.ref()) }, required);
export const Homework = defineModel('Homework', 'homework', {
  sessionId: c.ref(), sectionId: c.ref(), subjectId: c.ref(), createdBy: c.ref(), title: c.str(200), instructions: c.opt(c.text()), assignedOn: c.date(), dueOn: c.date(), allowLate: c.bool(true), maxMarks: c.opt(c.dec(6, 2)),
}, { tenancy: 'required', paranoid: true });
export const HomeworkSubmission = defineModel('HomeworkSubmission', 'homework_submissions', {
  homeworkId: c.ref(), studentId: c.ref(), answer: c.opt(c.text()), status: c.oneOf(['submitted', 'returned', 'graded'], 'submitted'), isLate: c.bool(), submittedAt: c.at(), marks: c.opt(c.dec(6, 2)), feedback: c.opt(c.str(2000)), reviewedBy: c.opt(c.ref()), reviewedAt: c.opt(c.at()),
}, required);
/** Belongs to the homework or to one submission, never both. */
export const HomeworkFile = defineModel('HomeworkFile', 'homework_files', { homeworkId: c.opt(c.ref()), submissionId: c.opt(c.ref()), fileId: c.ref() }, required);

StudentAttendance.belongsTo(Student, { as: 'student', foreignKey: 'studentId' });
StudentAttendance.belongsTo(Section, { as: 'section', foreignKey: 'sectionId' });
AttendanceCorrection.belongsTo(User, { as: 'user', foreignKey: 'correctedBy' });
TimetableEntry.belongsTo(Section, { as: 'section', foreignKey: 'sectionId' });
TimetableEntry.belongsTo(Subject, { as: 'subject', foreignKey: 'subjectId' });
TimetableEntry.belongsTo(Employee, { as: 'employee', foreignKey: 'employeeId' });
TimetableEntry.belongsTo(Room, { as: 'room', foreignKey: 'roomId' });
Homework.belongsTo(AcademicSession, { as: 'session', foreignKey: 'sessionId' });
Homework.belongsTo(Section, { as: 'section', foreignKey: 'sectionId' });
Homework.belongsTo(Subject, { as: 'subject', foreignKey: 'subjectId' });
Homework.belongsTo(User, { as: 'creator', foreignKey: 'createdBy' });
Homework.hasMany(HomeworkFile, { as: 'files', foreignKey: 'homeworkId' });
HomeworkSubmission.belongsTo(Homework, { as: 'homework', foreignKey: 'homeworkId' });
HomeworkSubmission.belongsTo(Student, { as: 'student', foreignKey: 'studentId' });
HomeworkSubmission.hasMany(HomeworkFile, { as: 'files', foreignKey: 'submissionId' });
HomeworkFile.belongsTo(StoredFile, { as: 'file', foreignKey: 'fileId' });
