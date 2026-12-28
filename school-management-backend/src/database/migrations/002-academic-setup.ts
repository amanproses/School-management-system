import { migration, tenantFk, tenantTable } from './helpers.ts';

export default migration('002-academic-setup', [
  tenantTable('academic_sessions', [
    'name VARCHAR(60) NOT NULL', 'starts_on DATE NOT NULL', 'ends_on DATE NOT NULL', 'is_current TINYINT(1) NOT NULL DEFAULT 0', "status VARCHAR(30) NOT NULL DEFAULT 'active'",
    // Generated column is NULL unless current, so the unique key allows exactly one current session per school.
    'current_marker TINYINT GENERATED ALWAYS AS (IF(is_current = 1, 1, NULL)) STORED',
    'UNIQUE KEY uq_sessions_name (school_id, name)', 'UNIQUE KEY uq_sessions_current (school_id, current_marker)',
    'CONSTRAINT ck_sessions_dates CHECK (ends_on > starts_on)',
  ]),
  tenantTable('departments', ['name VARCHAR(100) NOT NULL', 'description VARCHAR(255)', 'is_active TINYINT(1) NOT NULL DEFAULT 1', 'UNIQUE KEY uq_departments_name (school_id, name)']),
  tenantTable('designations', ['name VARCHAR(100) NOT NULL', 'is_active TINYINT(1) NOT NULL DEFAULT 1', 'UNIQUE KEY uq_designations_name (school_id, name)']),
  tenantTable('classes', [
    'name VARCHAR(60) NOT NULL', 'code VARCHAR(20) NOT NULL', 'sort_order INT NOT NULL DEFAULT 0', 'is_active TINYINT(1) NOT NULL DEFAULT 1',
    'UNIQUE KEY uq_classes_name (school_id, name)', 'UNIQUE KEY uq_classes_code (school_id, code)',
  ]),
  tenantTable('sections', [
    'class_id {id} NOT NULL', 'name VARCHAR(30) NOT NULL', 'capacity INT', 'is_active TINYINT(1) NOT NULL DEFAULT 1',
    'UNIQUE KEY uq_sections_name (school_id, class_id, name)', 'UNIQUE KEY uq_sections_class (school_id, class_id, id)', tenantFk('sections', 'class_id', 'classes'),
  ]),
  tenantTable('subjects', [
    'name VARCHAR(100) NOT NULL', 'code VARCHAR(20) NOT NULL', "type VARCHAR(30) NOT NULL DEFAULT 'theory'", 'is_active TINYINT(1) NOT NULL DEFAULT 1',
    'UNIQUE KEY uq_subjects_code (school_id, code)', 'UNIQUE KEY uq_subjects_name (school_id, name)',
  ]),
  tenantTable('class_subjects', [
    'class_id {id} NOT NULL', 'subject_id {id} NOT NULL', 'is_elective TINYINT(1) NOT NULL DEFAULT 0',
    'UNIQUE KEY uq_class_subjects (school_id, class_id, subject_id)', tenantFk('class_subjects', 'class_id', 'classes'), tenantFk('class_subjects', 'subject_id', 'subjects'),
  ]),
  tenantTable('rooms', ['name VARCHAR(60) NOT NULL', 'capacity INT', 'is_active TINYINT(1) NOT NULL DEFAULT 1', 'UNIQUE KEY uq_rooms_name (school_id, name)']),
  tenantTable('onboarding_progress', ['current_step INT NOT NULL DEFAULT 1', 'completed_steps JSON NOT NULL', 'completed_at DATETIME', 'UNIQUE KEY uq_onboarding_school (school_id)']),
], ['academic_sessions', 'departments', 'designations', 'classes', 'sections', 'subjects', 'class_subjects', 'rooms', 'onboarding_progress']);
