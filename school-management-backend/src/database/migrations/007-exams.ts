import { migration, tenantFk, tenantTable } from './helpers.ts';

export default migration('007-exams', [
  tenantTable('exam_types', ['name VARCHAR(80) NOT NULL', 'description VARCHAR(255)', 'is_active TINYINT(1) NOT NULL DEFAULT 1', 'UNIQUE KEY uq_exam_types_name (school_id, name)']),
  tenantTable('grade_scales', ['name VARCHAR(80) NOT NULL', 'bands JSON NOT NULL', 'is_default TINYINT(1) NOT NULL DEFAULT 0', 'UNIQUE KEY uq_grade_scales_name (school_id, name)']),
  tenantTable('examinations', [
    'session_id {id} NOT NULL', 'exam_type_id {id} NOT NULL', 'grade_scale_id {id} NOT NULL', 'name VARCHAR(120) NOT NULL', 'starts_on DATE NOT NULL', 'ends_on DATE NOT NULL', "status VARCHAR(30) NOT NULL DEFAULT 'draft'", 'published_at DATETIME', 'published_by {id}',
    'UNIQUE KEY uq_examinations_name (school_id, session_id, name)', tenantFk('examinations', 'session_id', 'academic_sessions'), tenantFk('examinations', 'exam_type_id', 'exam_types'), tenantFk('examinations', 'grade_scale_id', 'grade_scales'), 'CONSTRAINT ck_examinations_dates CHECK (ends_on >= starts_on)',
  ]),
  tenantTable('examination_classes', ['examination_id {id} NOT NULL', 'class_id {id} NOT NULL', 'UNIQUE KEY uq_examination_classes (school_id, examination_id, class_id)', tenantFk('examination_classes', 'examination_id', 'examinations'), tenantFk('examination_classes', 'class_id', 'classes')]),
  tenantTable('examination_subjects', [
    'examination_id {id} NOT NULL', 'class_id {id} NOT NULL', 'subject_id {id} NOT NULL', 'date DATE NOT NULL', 'starts_at TIME NOT NULL', 'ends_at TIME NOT NULL', 'room_id {id}', 'max_marks DECIMAL(6,2) NOT NULL', 'pass_marks DECIMAL(6,2) NOT NULL',
    'UNIQUE KEY uq_examination_subjects (school_id, examination_id, class_id, subject_id)', tenantFk('examination_subjects', 'examination_id', 'examinations'), tenantFk('examination_subjects', 'class_id', 'classes'), tenantFk('examination_subjects', 'subject_id', 'subjects'), tenantFk('examination_subjects', 'room_id', 'rooms'),
    'CONSTRAINT ck_examination_subjects_times CHECK (ends_at > starts_at)', 'CONSTRAINT ck_examination_subjects_marks CHECK (max_marks > 0 AND pass_marks >= 0 AND pass_marks <= max_marks)',
  ]),
  // One sheet for each paper and section. This is what a teacher fills in and submits.
  tenantTable('mark_sheets', [
    'examination_id {id} NOT NULL', 'paper_id {id} NOT NULL', 'session_id {id} NOT NULL', 'section_id {id} NOT NULL', 'subject_id {id} NOT NULL', "status VARCHAR(30) NOT NULL DEFAULT 'open'", 'submitted_by {id}', 'submitted_at DATETIME', 'reviewed_by {id}', 'reviewed_at DATETIME', 'review_note VARCHAR(500)',
    'UNIQUE KEY uq_mark_sheets (school_id, paper_id, section_id)', 'KEY ix_mark_sheets_section (school_id, session_id, section_id)', tenantFk('mark_sheets', 'examination_id', 'examinations'), tenantFk('mark_sheets', 'paper_id', 'examination_subjects'), tenantFk('mark_sheets', 'session_id', 'academic_sessions'), tenantFk('mark_sheets', 'section_id', 'sections'), tenantFk('mark_sheets', 'subject_id', 'subjects'),
  ]),
  tenantTable('student_marks', [
    'paper_id {id} NOT NULL', 'student_id {id} NOT NULL', "status VARCHAR(30) NOT NULL DEFAULT 'present'", 'marks DECIMAL(6,2)', 'remark VARCHAR(255)', 'entered_by {id}',
    'UNIQUE KEY uq_student_marks (school_id, paper_id, student_id)', 'KEY ix_student_marks_student (school_id, student_id)', tenantFk('student_marks', 'paper_id', 'examination_subjects'), tenantFk('student_marks', 'student_id', 'students'),
    "CONSTRAINT ck_student_marks_status CHECK ((status = 'present') = (marks IS NOT NULL))",
  ]),
  tenantTable('mark_corrections', [
    'mark_id {id} NOT NULL', 'from_status VARCHAR(30) NOT NULL', 'from_marks DECIMAL(6,2)', 'to_status VARCHAR(30) NOT NULL', 'to_marks DECIMAL(6,2)', 'reason VARCHAR(500) NOT NULL', 'corrected_by {id} NOT NULL',
    tenantFk('mark_corrections', 'mark_id', 'student_marks'), tenantFk('mark_corrections', 'corrected_by', 'users'),
  ], { appendOnly: true }),
  // A correction adds a version. Earlier versions are never changed, apart from is_current.
  tenantTable('report_cards', [
    'examination_id {id} NOT NULL', 'student_id {id} NOT NULL', 'class_id {id} NOT NULL', 'section_id {id} NOT NULL', 'version INT NOT NULL', 'is_current TINYINT(1) NOT NULL DEFAULT 1', 'total DECIMAL(8,2) NOT NULL', 'max_total DECIMAL(8,2) NOT NULL', 'percentage DECIMAL(5,2) NOT NULL', 'grade VARCHAR(20) NOT NULL', 'result VARCHAR(30) NOT NULL', 'content JSON NOT NULL',
    'UNIQUE KEY uq_report_cards (school_id, examination_id, student_id, version)', 'KEY ix_report_cards_student (school_id, student_id)', tenantFk('report_cards', 'examination_id', 'examinations'), tenantFk('report_cards', 'student_id', 'students'), tenantFk('report_cards', 'class_id', 'classes'), tenantFk('report_cards', 'section_id', 'sections'),
  ]),
], ['exam_types', 'grade_scales', 'examinations', 'examination_classes', 'examination_subjects', 'mark_sheets', 'student_marks', 'mark_corrections', 'report_cards']);
