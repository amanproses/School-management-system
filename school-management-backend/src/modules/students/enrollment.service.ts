import { AcademicSession, SchoolClass, Section, Student, StudentEnrollment } from '../../database/models/index.ts';
import { conflict, found, unprocessable } from '../../shared/errors.ts';
import { today } from '../../shared/person.ts';
import { invoiceEnrolment } from '../fees/billing.service.ts';

type StudentRow = InstanceType<typeof Student>;
export interface Placement { sessionId: string; sectionId: string; rollNumber?: string | null }

/** Checks that a section can take one more student. The section row stays locked until the transaction ends. */
async function openSection(sectionId: string, sessionId: string, rollNumber: string | null | undefined, exceptEnrollment?: string) {
  const section = found(await Section.findByPk(sectionId, { lock: true }), 'Section');
  if (!section.isActive) throw unprocessable('This section is not active');
  const members = await StudentEnrollment.findAll({ where: { sessionId, sectionId } });
  const others = members.filter((m) => m.id !== exceptEnrollment);
  if (section.capacity && others.filter((m) => m.status === 'active').length >= section.capacity) throw unprocessable(`Section ${section.name} is full. It holds ${section.capacity} students.`);
  if (rollNumber && others.some((m) => m.rollNumber === rollNumber)) throw conflict(`Roll number ${rollNumber} is already used in this section`);
  return section;
}

export async function enrol(student: StudentRow, { sessionId, sectionId, rollNumber }: Placement) {
  const session = found(await AcademicSession.findByPk(sessionId), 'Academic session');
  if (session.status === 'closed') throw unprocessable('This session is closed');
  if (await StudentEnrollment.findOne({ where: { studentId: student.id, sessionId } })) throw conflict(`${student.fullName} is already enrolled in ${session.name}`);
  const section = await openSection(sectionId, sessionId, rollNumber);
  if (!found(await SchoolClass.findByPk(section.classId)).isActive) throw unprocessable('This class is not active');
  const enrollment = await StudentEnrollment.create({ studentId: student.id, sessionId, classId: section.classId, sectionId, rollNumber: rollNumber || null, enrolledOn: today() });
  await student.update({ currentEnrollmentId: enrollment.id });
  await invoiceEnrolment(enrollment);
  return enrollment;
}

/** Moves a student within the same session. Corrects a placement, so no new history row is made. */
export async function changePlacement(student: StudentRow, { sectionId, rollNumber }: { sectionId: string; rollNumber?: string | null }) {
  const enrollment = found(student.currentEnrollmentId ? await StudentEnrollment.findByPk(student.currentEnrollmentId, { lock: true }) : null, 'Enrollment');
  if (enrollment.status !== 'active') throw unprocessable('This enrollment has ended');
  const before = enrollment.get({ plain: true });
  const section = await openSection(sectionId, enrollment.sessionId, rollNumber, enrollment.id);
  await enrollment.update({ sectionId, classId: section.classId, rollNumber: rollNumber || null });
  return { before, enrollment };
}
