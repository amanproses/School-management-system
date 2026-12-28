import { migration, tenantFk, tenantTable } from './helpers.ts';

const person = ['first_name VARCHAR(80) NOT NULL', 'last_name VARCHAR(80)', 'full_name VARCHAR(161) NOT NULL', 'gender VARCHAR(30)', 'date_of_birth DATE'];
const address = ['address_line VARCHAR(255)', 'city VARCHAR(100)', 'state VARCHAR(100)', 'postal_code VARCHAR(20)'];

export default migration('004-people', [
  tenantTable('employees', [
    'employee_code VARCHAR(30) NOT NULL', 'user_id {id}', ...person, 'email VARCHAR(190)', 'phone VARCHAR(30) NOT NULL', ...address, 'photo_file_id {id}',
    'department_id {id}', 'designation_id {id}', 'is_teacher TINYINT(1) NOT NULL DEFAULT 0', "status VARCHAR(30) NOT NULL DEFAULT 'active'", 'joined_on DATE NOT NULL', 'left_on DATE',
    'qualifications JSON NOT NULL', 'experience_years INT', 'emergency_contact VARCHAR(150)', 'salary DECIMAL(12,2)',
    'UNIQUE KEY uq_employees_code (school_id, employee_code)', 'UNIQUE KEY uq_employees_user (user_id)', 'KEY ix_employees_name (school_id, full_name)',
    tenantFk('employees', 'user_id', 'users'), tenantFk('employees', 'photo_file_id', 'files'), tenantFk('employees', 'department_id', 'departments'), tenantFk('employees', 'designation_id', 'designations'),
  ], { softDelete: true }),
  tenantTable('employee_documents', ['employee_id {id} NOT NULL', 'name VARCHAR(100) NOT NULL', 'file_id {id} NOT NULL', tenantFk('employee_documents', 'employee_id', 'employees'), tenantFk('employee_documents', 'file_id', 'files')]),
  tenantTable('teacher_assignments', [
    'session_id {id} NOT NULL', 'section_id {id} NOT NULL', 'subject_id {id}', 'employee_id {id} NOT NULL',
    // One teacher for each subject of a section, and one class teacher (no subject).
    "subject_slot CHAR(36) CHARACTER SET ascii COLLATE ascii_bin GENERATED ALWAYS AS (IFNULL(subject_id, 'class-teacher')) STORED",
    'UNIQUE KEY uq_teacher_assignments_slot (school_id, session_id, section_id, subject_slot)', 'KEY ix_teacher_assignments_employee (school_id, employee_id, session_id)',
    tenantFk('teacher_assignments', 'session_id', 'academic_sessions'), tenantFk('teacher_assignments', 'section_id', 'sections'), tenantFk('teacher_assignments', 'subject_id', 'subjects'), tenantFk('teacher_assignments', 'employee_id', 'employees'),
  ]),
  tenantTable('employee_attendance', [
    'employee_id {id} NOT NULL', 'date DATE NOT NULL', 'status VARCHAR(30) NOT NULL', 'check_in TIME', 'check_out TIME', 'note VARCHAR(255)', 'marked_by {id}',
    'UNIQUE KEY uq_employee_attendance (school_id, employee_id, date)', 'KEY ix_employee_attendance_date (school_id, date)', tenantFk('employee_attendance', 'employee_id', 'employees'),
  ]),
  tenantTable('leave_types', ['name VARCHAR(60) NOT NULL', 'days_per_year INT', 'is_paid TINYINT(1) NOT NULL DEFAULT 1', 'is_active TINYINT(1) NOT NULL DEFAULT 1', 'UNIQUE KEY uq_leave_types_name (school_id, name)']),
  tenantTable('employee_leaves', [
    'employee_id {id} NOT NULL', 'leave_type_id {id} NOT NULL', 'starts_on DATE NOT NULL', 'ends_on DATE NOT NULL', 'days INT NOT NULL', 'reason VARCHAR(500) NOT NULL', "status VARCHAR(30) NOT NULL DEFAULT 'pending'",
    'reviewed_by {id}', 'reviewed_at DATETIME', 'review_note VARCHAR(500)', 'KEY ix_employee_leaves_status (school_id, status, starts_on)', 'KEY ix_employee_leaves_employee (school_id, employee_id, starts_on)',
    tenantFk('employee_leaves', 'employee_id', 'employees'), tenantFk('employee_leaves', 'leave_type_id', 'leave_types'), 'CONSTRAINT ck_employee_leaves_dates CHECK (ends_on >= starts_on)',
  ]),
  tenantTable('students', [
    'admission_number VARCHAR(30) NOT NULL', 'user_id {id}', 'current_enrollment_id {id}', ...person, 'blood_group VARCHAR(5)', 'nationality VARCHAR(60)', 'email VARCHAR(190)', 'phone VARCHAR(30)', ...address, 'photo_file_id {id}',
    'admitted_on DATE NOT NULL', 'previous_school VARCHAR(200)', 'medical_notes TEXT', "status VARCHAR(30) NOT NULL DEFAULT 'active'", 'left_on DATE', 'leaving_reason VARCHAR(500)',
    'UNIQUE KEY uq_students_admission (school_id, admission_number)', 'UNIQUE KEY uq_students_user (user_id)', 'KEY ix_students_name (school_id, full_name)', 'KEY ix_students_status (school_id, status)',
    tenantFk('students', 'user_id', 'users'), tenantFk('students', 'photo_file_id', 'files'),
  ], { softDelete: true }),
  tenantTable('student_enrollments', [
    'student_id {id} NOT NULL', 'session_id {id} NOT NULL', 'class_id {id} NOT NULL', 'section_id {id} NOT NULL', 'roll_number VARCHAR(20)', "status VARCHAR(30) NOT NULL DEFAULT 'active'", 'enrolled_on DATE NOT NULL', 'ended_on DATE',
    'UNIQUE KEY uq_enrollments_session (school_id, student_id, session_id)', 'UNIQUE KEY uq_enrollments_roll (school_id, session_id, section_id, roll_number)', 'KEY ix_enrollments_section (school_id, section_id, session_id, status)',
    tenantFk('student_enrollments', 'student_id', 'students'), tenantFk('student_enrollments', 'session_id', 'academic_sessions'), tenantFk('student_enrollments', 'class_id', 'classes'), tenantFk('student_enrollments', 'section_id', 'sections'),
  ]),
  `ALTER TABLE students ADD ${tenantFk('students', 'current_enrollment_id', 'student_enrollments')}`,
  tenantTable('parents', [
    'user_id {id}', 'name VARCHAR(150) NOT NULL', 'phone VARCHAR(30) NOT NULL', 'email VARCHAR(190)', 'occupation VARCHAR(100)', ...address,
    'UNIQUE KEY uq_parents_user (user_id)', 'KEY ix_parents_phone (school_id, phone)', tenantFk('parents', 'user_id', 'users'),
  ], { softDelete: true }),
  tenantTable('student_parents', [
    'student_id {id} NOT NULL', 'parent_id {id} NOT NULL', 'relation VARCHAR(30) NOT NULL', 'is_primary TINYINT(1) NOT NULL DEFAULT 0',
    'UNIQUE KEY uq_student_parents (school_id, student_id, parent_id)', 'KEY ix_student_parents_parent (school_id, parent_id)', tenantFk('student_parents', 'student_id', 'students'), tenantFk('student_parents', 'parent_id', 'parents'),
  ]),
  tenantTable('student_admissions', [
    'application_number VARCHAR(30) NOT NULL', 'session_id {id} NOT NULL', 'class_id {id} NOT NULL', "status VARCHAR(30) NOT NULL DEFAULT 'enquiry'", ...person, ...address, 'previous_school VARCHAR(200)',
    'guardian_name VARCHAR(150) NOT NULL', 'guardian_relation VARCHAR(30) NOT NULL', 'guardian_phone VARCHAR(30) NOT NULL', 'guardian_email VARCHAR(190)', 'notes VARCHAR(1000)', 'review_note VARCHAR(500)', 'reviewed_by {id}', 'reviewed_at DATETIME', 'student_id {id}',
    'UNIQUE KEY uq_admissions_number (school_id, application_number)', 'KEY ix_admissions_status (school_id, status, created_at)',
    tenantFk('student_admissions', 'session_id', 'academic_sessions'), tenantFk('student_admissions', 'class_id', 'classes'), tenantFk('student_admissions', 'student_id', 'students'),
  ]),
  tenantTable('student_documents', [
    'student_id {id}', 'admission_id {id}', 'name VARCHAR(100) NOT NULL', 'file_id {id} NOT NULL',
    tenantFk('student_documents', 'student_id', 'students'), tenantFk('student_documents', 'admission_id', 'student_admissions'), tenantFk('student_documents', 'file_id', 'files'),
    'CONSTRAINT ck_student_documents_owner CHECK (student_id IS NOT NULL OR admission_id IS NOT NULL)',
  ]),
], ['employees', 'employee_documents', 'teacher_assignments', 'employee_attendance', 'leave_types', 'employee_leaves', 'students', 'student_enrollments', 'parents', 'student_parents', 'student_admissions', 'student_documents']);
