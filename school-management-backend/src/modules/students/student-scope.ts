import { Op, type WhereOptions } from 'sequelize';
import { AcademicSession, Employee, Parent, Student, StudentEnrollment, StudentParent, TeacherAssignment } from '../../database/models/index.ts';
import type { AuthContext } from '../../shared/auth-context.ts';
import { found } from '../../shared/errors.ts';

export const currentSession = () => AcademicSession.findOne({ where: { isCurrent: true } });
export const employeeOf = (auth: AuthContext) => Employee.findOne({ where: { userId: auth.userId } });

/** What the signed-in teacher teaches in the current session. A row without a subject means class teacher. */
export async function assignmentsOf(auth: AuthContext) {
  const [session, employee] = await Promise.all([currentSession(), employeeOf(auth)]);
  if (!session || !employee || employee.status === 'left') return [];
  return TeacherAssignment.findAll({ where: { sessionId: session.id, employeeId: employee.id } });
}

/** Students a user may see: own record, linked children, students of assigned sections, or all. Undefined means no limit. */
export async function studentScope(auth: AuthContext): Promise<WhereOptions | undefined> {
  if (auth.userType === 'student') return { userId: auth.userId };
  if (auth.userType === 'parent') {
    const parent = await Parent.findOne({ where: { userId: auth.userId } });
    const links = parent ? await StudentParent.findAll({ where: { parentId: parent.id } }) : [];
    return { id: links.map((l) => l.studentId) };
  }
  if (auth.can('student.view_all')) return undefined;
  const assignments = await assignmentsOf(auth);
  if (!assignments.length) return { id: [] };
  const enrollments = await StudentEnrollment.findAll({
    attributes: ['studentId'], where: { sessionId: assignments[0]!.sessionId, sectionId: [...new Set(assignments.map((a) => a.sectionId))], status: 'active' },
  });
  return { id: enrollments.map((e) => e.studentId) };
}
export async function findStudent(auth: AuthContext, id: string, lock = false) {
  const scope = await studentScope(auth);
  return found(await Student.findOne({ where: { [Op.and]: [{ id }, ...(scope ? [scope] : [])] } as WhereOptions, ...(lock ? { lock: true } : {}) }), 'Student');
}

/** Current class placements of a student's own record or a parent's children. */
export async function portalPlacements(auth: AuthContext) {
  const [session, scope] = await Promise.all([currentSession(), studentScope(auth)]);
  if (!session || !scope) return [];
  const students = await Student.findAll({ attributes: ['id', 'fullName'], where: scope });
  const names = new Map(students.map((s) => [s.id, s.fullName]));
  const enrollments = await StudentEnrollment.findAll({ where: { sessionId: session.id, studentId: [...names.keys()], status: 'active' } });
  return enrollments.map((e) => ({ studentId: e.studentId, studentName: names.get(e.studentId)!, sectionId: e.sectionId, enrolledOn: e.enrolledOn }));
}
export const isPortal = (auth: AuthContext) => auth.userType === 'student' || auth.userType === 'parent';

/** The same limit for records that belong to a student, such as invoices. */
export async function ownedByStudentScope(auth: AuthContext): Promise<WhereOptions | undefined> {
  const scope = await studentScope(auth);
  return scope && { studentId: (await Student.findAll({ attributes: ['id'], where: scope })).map((s) => s.id) };
}
