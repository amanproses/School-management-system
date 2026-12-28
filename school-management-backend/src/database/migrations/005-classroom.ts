import { migration, tenantFk, tenantTable } from './helpers.ts';

export default migration('005-classroom', [
  tenantTable('student_attendance', [
    'student_id {id} NOT NULL', 'session_id {id} NOT NULL', 'section_id {id} NOT NULL', 'date DATE NOT NULL', 'status VARCHAR(30) NOT NULL', 'note VARCHAR(255)', 'marked_by {id}',
    'UNIQUE KEY uq_student_attendance (school_id, student_id, session_id, date)', 'KEY ix_student_attendance_section (school_id, section_id, date)', 'KEY ix_student_attendance_date (school_id, date)',
    tenantFk('student_attendance', 'student_id', 'students'), tenantFk('student_attendance', 'session_id', 'academic_sessions'), tenantFk('student_attendance', 'section_id', 'sections'),
  ]),
  tenantTable('attendance_corrections', [
    'attendance_id {id} NOT NULL', 'from_status VARCHAR(30) NOT NULL', 'to_status VARCHAR(30) NOT NULL', 'reason VARCHAR(500) NOT NULL', 'corrected_by {id} NOT NULL',
    tenantFk('attendance_corrections', 'attendance_id', 'student_attendance'), tenantFk('attendance_corrections', 'corrected_by', 'users'),
  ], { appendOnly: true }),
  tenantTable('timetable_periods', ['name VARCHAR(60) NOT NULL', 'starts_at TIME NOT NULL', 'ends_at TIME NOT NULL', 'is_break TINYINT(1) NOT NULL DEFAULT 0', 'UNIQUE KEY uq_timetable_periods_name (school_id, name)', 'CONSTRAINT ck_timetable_periods_times CHECK (ends_at > starts_at)']),
  tenantTable('timetable_entries', [
    'session_id {id} NOT NULL', 'section_id {id} NOT NULL', 'day_of_week INT NOT NULL', 'period_id {id} NOT NULL', 'subject_id {id} NOT NULL', 'employee_id {id} NOT NULL', 'room_id {id}',
    // The database itself refuses a double booking, also when two people save at the same moment.
    'UNIQUE KEY uq_timetable_section (school_id, session_id, day_of_week, period_id, section_id)', 'UNIQUE KEY uq_timetable_teacher (school_id, session_id, day_of_week, period_id, employee_id)', 'UNIQUE KEY uq_timetable_room (school_id, session_id, day_of_week, period_id, room_id)',
    tenantFk('timetable_entries', 'session_id', 'academic_sessions'), tenantFk('timetable_entries', 'section_id', 'sections'), tenantFk('timetable_entries', 'period_id', 'timetable_periods'), tenantFk('timetable_entries', 'subject_id', 'subjects'), tenantFk('timetable_entries', 'employee_id', 'employees'), tenantFk('timetable_entries', 'room_id', 'rooms'),
    'CONSTRAINT ck_timetable_entries_day CHECK (day_of_week BETWEEN 1 AND 7)',
  ]),
  tenantTable('homework', [
    'session_id {id} NOT NULL', 'section_id {id} NOT NULL', 'subject_id {id} NOT NULL', 'created_by {id} NOT NULL', 'title VARCHAR(200) NOT NULL', 'instructions TEXT', 'assigned_on DATE NOT NULL', 'due_on DATE NOT NULL', 'allow_late TINYINT(1) NOT NULL DEFAULT 1', 'max_marks DECIMAL(6,2)',
    'KEY ix_homework_section (school_id, session_id, section_id, due_on)', tenantFk('homework', 'session_id', 'academic_sessions'), tenantFk('homework', 'section_id', 'sections'), tenantFk('homework', 'subject_id', 'subjects'), tenantFk('homework', 'created_by', 'users'), 'CONSTRAINT ck_homework_dates CHECK (due_on >= assigned_on)',
  ], { softDelete: true }),
  tenantTable('homework_submissions', [
    'homework_id {id} NOT NULL', 'student_id {id} NOT NULL', 'answer TEXT', "status VARCHAR(30) NOT NULL DEFAULT 'submitted'", 'is_late TINYINT(1) NOT NULL DEFAULT 0', 'submitted_at DATETIME NOT NULL', 'marks DECIMAL(6,2)', 'feedback VARCHAR(2000)', 'reviewed_by {id}', 'reviewed_at DATETIME',
    'UNIQUE KEY uq_homework_submissions (school_id, homework_id, student_id)', 'KEY ix_homework_submissions_student (school_id, student_id)', tenantFk('homework_submissions', 'homework_id', 'homework'), tenantFk('homework_submissions', 'student_id', 'students'),
  ]),
  tenantTable('homework_files', [
    'homework_id {id}', 'submission_id {id}', 'file_id {id} NOT NULL', 'UNIQUE KEY uq_homework_files (school_id, file_id)', tenantFk('homework_files', 'homework_id', 'homework'), tenantFk('homework_files', 'submission_id', 'homework_submissions'), tenantFk('homework_files', 'file_id', 'files'),
    'CONSTRAINT ck_homework_files_owner CHECK ((homework_id IS NULL) <> (submission_id IS NULL))',
  ]),
], ['student_attendance', 'attendance_corrections', 'timetable_periods', 'timetable_entries', 'homework', 'homework_submissions', 'homework_files']);
