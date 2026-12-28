import { schoolPermissions, type Permission } from './catalogue.ts';

export interface RoleTemplate {
  code: string;
  name: string;
  description: string;
  permissions: Permission[];
}
/** Actions that only make sense for a parent or student acting for themselves. */
const portalOnly: Permission[] = ['homework.submit', 'fee.pay'];
const except = (...codes: Permission[]) => schoolPermissions.filter((p) => !codes.includes(p) && !portalOnly.includes(p));

const principal = except(
  'role.manage', 'user.manage', 'school.update', 'fee.create', 'fee.collect', 'fee.refund', 'fee.waive', 'employee.delete', 'student.delete',
);

export const SCHOOL_ADMIN = 'school_admin';

export const roleTemplates: RoleTemplate[] = [
  { code: SCHOOL_ADMIN, name: 'School Admin', description: 'Full control of the school', permissions: except() },
  { code: 'principal', name: 'Principal', description: 'Academic oversight and approvals', permissions: principal },
  {
    code: 'vice_principal', name: 'Vice Principal', description: 'Supports the principal',
    permissions: principal.filter((p) => !['employee.salary.view', 'exam.publish', 'audit.view'].includes(p)),
  },
  {
    code: 'teacher', name: 'Teacher', description: 'Teaches assigned classes and subjects',
    permissions: [
      'academic.view', 'student.view', 'attendance.view', 'attendance.mark', 'timetable.view', 'homework.view', 'homework.create',
      'homework.grade', 'exam.view', 'exam.marks.enter', 'library.view', 'announcement.view', 'leave.apply', 'reports.view',
    ],
  },
  {
    code: 'accountant', name: 'Accountant', description: 'Fees and payments',
    permissions: [
      'academic.view', 'student.view', 'student.view_all', 'parent.view', 'fee.view', 'fee.create', 'fee.collect', 'fee.discount',
      'reports.financial', 'reports.export', 'announcement.view', 'leave.apply',
    ],
  },
  {
    code: 'receptionist', name: 'Receptionist / Admission Staff', description: 'Enquiries and admissions',
    permissions: [
      'academic.view', 'admission.view', 'admission.create', 'admission.update', 'student.view', 'student.view_all', 'student.create',
      'student.update', 'student.documents', 'parent.view', 'parent.manage', 'announcement.view', 'leave.apply',
    ],
  },
  {
    code: 'librarian', name: 'Librarian', description: 'Library operations',
    permissions: ['library.view', 'library.manage', 'library.issue', 'announcement.view', 'leave.apply'],
  },
  {
    code: 'transport_manager', name: 'Transport Manager', description: 'Transport operations',
    permissions: ['transport.view', 'transport.manage', 'announcement.view', 'leave.apply'],
  },
  {
    code: 'hr_staff', name: 'HR Staff', description: 'Employees, attendance and leave',
    permissions: [
      'academic.view', 'teacher.view', 'teacher.create', 'employee.view', 'employee.create', 'employee.update', 'employee.delete',
      'employee.salary.view', 'employee_attendance.view', 'employee_attendance.mark', 'leave.apply', 'leave.view', 'leave.approve',
      'reports.administrative', 'reports.export', 'announcement.view',
    ],
  },
  { code: 'staff', name: 'Other Staff', description: 'Basic staff access', permissions: ['announcement.view', 'leave.apply'] },
  {
    code: 'parent', name: 'Parent', description: 'Linked children only',
    permissions: ['student.view', 'attendance.view', 'timetable.view', 'homework.view', 'exam.view', 'fee.view', 'fee.pay', 'transport.view', 'announcement.view'],
  },
  {
    code: 'student', name: 'Student', description: 'Own record only',
    permissions: ['student.view', 'attendance.view', 'timetable.view', 'homework.view', 'homework.submit', 'exam.view', 'fee.view', 'library.view', 'transport.view', 'announcement.view'],
  },
];
