import { c, defineModel } from '../define.ts';
import { School } from './core.ts';

const required = { tenancy: 'required' } as const;

export const AcademicSession = defineModel('AcademicSession', 'academic_sessions', {
  name: c.str(60), startsOn: c.date(), endsOn: c.date(), isCurrent: c.bool(), status: c.oneOf(['active', 'closed'], 'active'),
}, required);
export const Department = defineModel('Department', 'departments', {
  name: c.str(100), description: c.opt(c.str(255)), isActive: c.bool(true),
}, required);
export const Designation = defineModel('Designation', 'designations', { name: c.str(100), isActive: c.bool(true) }, required);
export const SchoolClass = defineModel('SchoolClass', 'classes', {
  name: c.str(60), code: c.str(20), sortOrder: c.def(c.int(), 0), isActive: c.bool(true),
}, required);
export const Section = defineModel('Section', 'sections', {
  classId: c.ref(), name: c.str(30), capacity: c.opt(c.int()), isActive: c.bool(true),
}, required);
export const Subject = defineModel('Subject', 'subjects', {
  name: c.str(100), code: c.str(20), type: c.oneOf(['theory', 'practical', 'both'], 'theory'), isActive: c.bool(true),
}, required);
export const ClassSubject = defineModel('ClassSubject', 'class_subjects', {
  classId: c.ref(), subjectId: c.ref(), isElective: c.bool(),
}, required);
export const Room = defineModel('Room', 'rooms', { name: c.str(60), capacity: c.opt(c.int()), isActive: c.bool(true) }, required);
export const OnboardingProgress = defineModel('OnboardingProgress', 'onboarding_progress', {
  currentStep: c.def(c.int(), 1), completedSteps: c.json<number[]>(), completedAt: c.opt(c.at()),
}, required);

SchoolClass.hasMany(Section, { as: 'sections', foreignKey: 'classId' });
Section.belongsTo(SchoolClass, { as: 'class', foreignKey: 'classId' });
SchoolClass.hasMany(ClassSubject, { as: 'classSubjects', foreignKey: 'classId' });
ClassSubject.belongsTo(SchoolClass, { as: 'class', foreignKey: 'classId' });
ClassSubject.belongsTo(Subject, { as: 'subject', foreignKey: 'subjectId' });
Subject.hasMany(ClassSubject, { as: 'classSubjects', foreignKey: 'subjectId' });
OnboardingProgress.belongsTo(School, { as: 'school', foreignKey: 'schoolId' });
