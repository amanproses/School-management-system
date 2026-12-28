import { c, defineModel } from '../define.ts';
import { AcademicSession, Department, Designation, SchoolClass, Section, Subject } from './academic.ts';
import { StoredFile, User } from './core.ts';

const required = { tenancy: 'required' } as const;
const kept = { tenancy: 'required', paranoid: true } as const;
export const GENDERS = ['female', 'male', 'other'] as const;
export const RELATIONS = ['mother', 'father', 'guardian', 'other'] as const;

const person = () => ({ firstName: c.str(80), lastName: c.opt(c.str(80)), fullName: c.str(161), gender: c.opt(c.oneOf(GENDERS)), dateOfBirth: c.opt(c.date()) });
const address = () => ({ addressLine: c.opt(c.str(255)), city: c.opt(c.str(100)), state: c.opt(c.str(100)), postalCode: c.opt(c.str(20)) });
export interface Qualification { title: string; institution?: string | null; year?: number | null }

export const Employee = defineModel('Employee', 'employees', {
  employeeCode: c.str(30), userId: c.opt(c.ref()), ...person(), email: c.opt(c.str(190)), phone: c.str(30), ...address(), photoFileId: c.opt(c.ref()),
  departmentId: c.opt(c.ref()), designationId: c.opt(c.ref()), isTeacher: c.bool(), status: c.oneOf(['active', 'on_leave', 'left'], 'active'), joinedOn: c.date(), leftOn: c.opt(c.date()),
  qualifications: c.json<Qualification[]>(), experienceYears: c.opt(c.int()), emergencyContact: c.opt(c.str(150)), salary: c.opt(c.dec()),
}, kept);
export const EmployeeDocument = defineModel('EmployeeDocument', 'employee_documents', { employeeId: c.ref(), name: c.str(100), fileId: c.ref() }, required);
/** Without a subject the employee is the class teacher of the section. */
export const TeacherAssignment = defineModel('TeacherAssignment', 'teacher_assignments', { sessionId: c.ref(), sectionId: c.ref(), subjectId: c.opt(c.ref()), employeeId: c.ref() }, required);
export const EmployeeAttendance = defineModel('EmployeeAttendance', 'employee_attendance', {
  employeeId: c.ref(), date: c.date(), status: c.oneOf(['present', 'absent', 'late', 'half_day', 'leave']), checkIn: c.opt(c.time()), checkOut: c.opt(c.time()), note: c.opt(c.str(255)), markedBy: c.opt(c.ref()),
}, required);
export const LeaveType = defineModel('LeaveType', 'leave_types', { name: c.str(60), daysPerYear: c.opt(c.int()), isPaid: c.bool(true), isActive: c.bool(true) }, required);
export const EmployeeLeave = defineModel('EmployeeLeave', 'employee_leaves', {
  employeeId: c.ref(), leaveTypeId: c.ref(), startsOn: c.date(), endsOn: c.date(), days: c.int(), reason: c.str(500), status: c.oneOf(['pending', 'approved', 'rejected', 'cancelled'], 'pending'),
  reviewedBy: c.opt(c.ref()), reviewedAt: c.opt(c.at()), reviewNote: c.opt(c.str(500)),
}, required);

export const Student = defineModel('Student', 'students', {
  admissionNumber: c.str(30), userId: c.opt(c.ref()), /** Latest enrollment, kept here so lists can filter by class */ currentEnrollmentId: c.opt(c.ref()), ...person(), bloodGroup: c.opt(c.str(5)), nationality: c.opt(c.str(60)),
  email: c.opt(c.str(190)), phone: c.opt(c.str(30)), ...address(), photoFileId: c.opt(c.ref()), admittedOn: c.date(), previousSchool: c.opt(c.str(200)), medicalNotes: c.opt(c.text()),
  status: c.oneOf(['active', 'graduated', 'transferred', 'withdrawn'], 'active'), leftOn: c.opt(c.date()), leavingReason: c.opt(c.str(500)),
}, kept);
export const StudentEnrollment = defineModel('StudentEnrollment', 'student_enrollments', {
  studentId: c.ref(), sessionId: c.ref(), classId: c.ref(), sectionId: c.ref(), rollNumber: c.opt(c.str(20)), status: c.oneOf(['active', 'promoted', 'repeated', 'graduated', 'transferred', 'withdrawn'], 'active'), enrolledOn: c.date(), endedOn: c.opt(c.date()),
}, required);
export const Parent = defineModel('Parent', 'parents', { userId: c.opt(c.ref()), name: c.str(150), phone: c.str(30), email: c.opt(c.str(190)), occupation: c.opt(c.str(100)), ...address() }, kept);
export const StudentParent = defineModel('StudentParent', 'student_parents', { studentId: c.ref(), parentId: c.ref(), relation: c.oneOf(RELATIONS), isPrimary: c.bool() }, required);
export const StudentAdmission = defineModel('StudentAdmission', 'student_admissions', {
  applicationNumber: c.str(30), sessionId: c.ref(), classId: c.ref(), status: c.oneOf(['enquiry', 'applied', 'under_review', 'approved', 'rejected', 'withdrawn', 'enrolled'], 'enquiry'), ...person(), ...address(), previousSchool: c.opt(c.str(200)),
  guardianName: c.str(150), guardianRelation: c.oneOf(RELATIONS), guardianPhone: c.str(30), guardianEmail: c.opt(c.str(190)), notes: c.opt(c.str(1000)), reviewNote: c.opt(c.str(500)), reviewedBy: c.opt(c.ref()), reviewedAt: c.opt(c.at()), studentId: c.opt(c.ref()),
}, required);
export const StudentDocument = defineModel('StudentDocument', 'student_documents', { studentId: c.opt(c.ref()), admissionId: c.opt(c.ref()), name: c.str(100), fileId: c.ref() }, required);

Employee.belongsTo(User, { as: 'user', foreignKey: 'userId' });
Employee.belongsTo(Department, { as: 'department', foreignKey: 'departmentId' });
Employee.belongsTo(Designation, { as: 'designation', foreignKey: 'designationId' });
EmployeeDocument.belongsTo(Employee, { as: 'employee', foreignKey: 'employeeId' });
EmployeeAttendance.belongsTo(Employee, { as: 'employee', foreignKey: 'employeeId' });
EmployeeLeave.belongsTo(Employee, { as: 'employee', foreignKey: 'employeeId' });
TeacherAssignment.belongsTo(Employee, { as: 'employee', foreignKey: 'employeeId' });
EmployeeLeave.belongsTo(LeaveType, { as: 'leaveType', foreignKey: 'leaveTypeId' });
TeacherAssignment.belongsTo(AcademicSession, { as: 'session', foreignKey: 'sessionId' });
TeacherAssignment.belongsTo(Section, { as: 'section', foreignKey: 'sectionId' });
TeacherAssignment.belongsTo(Subject, { as: 'subject', foreignKey: 'subjectId' });
Student.belongsTo(User, { as: 'user', foreignKey: 'userId' });
Student.belongsTo(StudentEnrollment, { as: 'currentEnrollment', foreignKey: 'currentEnrollmentId', constraints: false });
Student.hasMany(StudentEnrollment, { as: 'enrollments', foreignKey: 'studentId' });
Student.hasMany(StudentParent, { as: 'parentLinks', foreignKey: 'studentId' });
StudentEnrollment.belongsTo(Student, { as: 'student', foreignKey: 'studentId' });
StudentEnrollment.belongsTo(AcademicSession, { as: 'session', foreignKey: 'sessionId' });
StudentEnrollment.belongsTo(SchoolClass, { as: 'class', foreignKey: 'classId' });
StudentEnrollment.belongsTo(Section, { as: 'section', foreignKey: 'sectionId' });
Parent.belongsTo(User, { as: 'user', foreignKey: 'userId' });
Parent.hasMany(StudentParent, { as: 'childLinks', foreignKey: 'parentId' });
StudentParent.belongsTo(Student, { as: 'student', foreignKey: 'studentId' });
StudentParent.belongsTo(Parent, { as: 'parent', foreignKey: 'parentId' });
StudentAdmission.belongsTo(AcademicSession, { as: 'session', foreignKey: 'sessionId' });
StudentAdmission.belongsTo(SchoolClass, { as: 'class', foreignKey: 'classId' });
StudentDocument.belongsTo(StoredFile, { as: 'file', foreignKey: 'fileId' });
EmployeeDocument.belongsTo(StoredFile, { as: 'file', foreignKey: 'fileId' });
