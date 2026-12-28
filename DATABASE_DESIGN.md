# Database Design

MySQL 8.4, InnoDB, utf8mb4.

## Conventions

- Primary keys: UUID in `CHAR(36) ascii_bin`. Timestamps in UTC. School dates use `DATE`.
- Money: `DECIMAL(12,2)`, computed with decimal.js.
- **[T]** tenant table: `school_id NOT NULL`, `UNIQUE (school_id, id)` as the target of composite foreign keys.
- **[S]** soft delete through `deleted_at`.
- Codes that must be unique are unique within the school.

## Tables

**Platform:** schools, school_registrations, subscription_plans, school_subscriptions [T], platform_settings

**Auth:** users (`school_id` null for platform), roles (same), permissions, role_permissions, user_roles, refresh_tokens, user_tokens (activation, reset), login_attempts, audit_logs

**Shared:** files [T][S], grid_views, sequences [T], idempotency_keys [T]

**School setup [T]:** academic_sessions, departments, designations, classes, sections, subjects, class_subjects, teacher_assignments, rooms, onboarding_progress

**Students [T]:** student_admissions, students [S], parents [S], student_parents, student_documents, student_enrollments

**Employees [T]:** employees [S], employee_documents, employee_attendance, leave_types, employee_leaves

**Attendance [T]:** student_attendance, attendance_corrections

**Timetable [T]:** timetable_periods, timetable_entries

**Homework [T]:** homework [S], homework_files, homework_submissions

**Finance [T]:** fee_categories, fee_structures, fee_structure_items, fee_installments, fee_discounts, student_fee_invoices, student_fee_invoice_items, payments, payment_allocations, refunds, gateway_orders, gateway_events (the receipt number is on payments), refunds, gateway_orders, gateway_events

**Exams [T]:** grade_scales, examinations, examination_classes, examination_subjects (holds the exam timetable), student_marks, mark_corrections, report_cards

**Library [T]:** book_categories, books [S], book_copies, book_issues

**Transport [T]:** vehicles, drivers, transport_routes, transport_stops, student_transport

**Communication [T]:** announcements, announcement_targets, notifications

## Integrity rules held by the database

| Rule | Constraint |
|---|---|
| Admission number | `UNIQUE students (school_id, admission_number)` |
| One enrollment per session | `UNIQUE student_enrollments (school_id, student_id, session_id)` |
| One attendance row per day | `UNIQUE student_attendance (school_id, student_id, session_id, date)` |
| One mark per paper | `UNIQUE student_marks (school_id, examination_subject_id, student_id)` |
| No timetable clash | `UNIQUE timetable_entries` on teacher, section and room, each with session, day and period |
| Receipt and invoice numbers | `UNIQUE (school_id, number)` |
| Gateway event handled once | `UNIQUE gateway_events (gateway, event_id)` |
| Idempotent payments | `UNIQUE idempotency_keys (school_id, scope, key)` |

## Workflow coverage

| Workflow | Tables, in order |
|---|---|
| New school | school_registrations → schools → roles → users → user_tokens → onboarding_progress |
| New student | student_admissions → student_documents → students → parents → student_parents → student_enrollments → student_fee_invoices |
| New teacher | employees → users → user_roles → teacher_assignments |
| Attendance | teacher_assignments → student_enrollments → student_attendance → attendance_corrections |
| Fees | fee_structures → student_fee_invoices → payments → payment_allocations → refunds |
| Exams | examinations → examination_subjects → student_marks → report_cards |
| Parent / student | student_parents or students.user_id scope every read |
