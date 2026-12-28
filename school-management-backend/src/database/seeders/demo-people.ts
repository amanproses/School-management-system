import { nextNumber } from '../../shared/numbers.ts';
import { AcademicSession, ClassSubject, Department, Designation, Employee, FeeCategory, FeeInstallment, FeeStructure, FeeStructureItem, LeaveType, Parent, Room, SchoolClass, Section, Student, StudentAdmission, StudentEnrollment, StudentParent, Subject, TeacherAssignment, User } from '../models/index.ts';

const givenNames = ['Aarav', 'Diya', 'Kabir', 'Meera', 'Rohan', 'Isha', 'Vihaan', 'Anaya', 'Arjun', 'Tara', 'Nikhil', 'Pooja', 'Dev', 'Kavya', 'Yash', 'Riya'];
const familyNames = ['Sample', 'Example', 'Testwala', 'Placeholder', 'Demoson', 'Mockridge', 'Fixture'];
const none = async () => false;
const phone = (n: number) => `+91 90000${String(n).padStart(5, '0')}`;
/** The Indian school year runs from April to March. */
export function schoolYear(now = new Date()) {
  const start = now.getUTCMonth() >= 3 ? now.getUTCFullYear() : now.getUTCFullYear() - 1;
  const of = (y: number) => ({ name: `${y}-${String(y + 1).slice(2)}`, startsOn: `${y}-04-01`, endsOn: `${y + 1}-03-31` });
  return { current: of(start), next: of(start + 1) };
}

/** Fictional classes, staff, students and parents. Runs once for each school, inside its tenant context. */
export async function seedDemoPeople(domain: string) {
  if ((await AcademicSession.count()) > 0) return false;
  const years = schoolYear();
  const session = await AcademicSession.create({ ...years.current, isCurrent: true });
  await AcademicSession.create(years.next);
  const subjects = await Promise.all([['English', 'ENG'], ['Mathematics', 'MAT'], ['Science', 'SCI'], ['Social Studies', 'SST'], ['Hindi', 'HIN'], ['Computer Science', 'CS']].map(([name, code]) => Subject.create({ name: name!, code: code! })));
  const departments = await Promise.all(['Academics', 'Administration', 'Accounts', 'Library', 'Transport'].map((name) => Department.create({ name })));
  const designations = await Promise.all(['Teacher', 'Senior Teacher', 'Officer', 'Manager', 'Principal'].map((name) => Designation.create({ name })));
  await Promise.all(['Room 101', 'Room 102', 'Room 201', 'Science Lab'].map((name) => Room.create({ name, capacity: 40 })));
  await Promise.all([['Casual leave', 12], ['Sick leave', 10], ['Earned leave', 15]].map(([name, daysPerYear]) => LeaveType.create({ name: String(name), daysPerYear: Number(daysPerYear) })));

  const accounts = new Map((await User.findAll()).map((u) => [u.email.split('@')[0]!, u]));
  const hire = async (firstName: string, lastName: string, i: number, over: Partial<InstanceType<typeof Employee>> = {}) =>
    Employee.create({
      firstName, lastName, fullName: `${firstName} ${lastName}`, employeeCode: await nextNumber('employee', 'EMP', none), phone: phone(100 + i), email: `${firstName}.${lastName}@${domain}`.toLowerCase(), joinedOn: `${2015 + (i % 9)}-06-01`,
      gender: i % 2 ? 'male' : 'female', departmentId: departments[1]!.id, designationId: designations[2]!.id, qualifications: [], salary: `${30 + i}000.00`, ...over,
    });
  let n = 0;
  for (const [login, department, designation] of [['school.admin', 1, 3], ['principal', 0, 4], ['vice.principal', 0, 4], ['accountant', 2, 2], ['receptionist', 1, 2], ['librarian', 3, 2], ['transport.manager', 4, 3], ['hr.staff', 1, 2], ['staff', 1, 2]] as const) {
    const user = accounts.get(login)!;
    await hire('Demo', user.name.replace('Demo ', ''), n++, { userId: user.id, email: user.email, departmentId: departments[department]!.id, designationId: designations[designation]!.id });
  }
  const teaches = { isTeacher: true, departmentId: departments[0]!.id, designationId: designations[0]!.id, qualifications: [{ title: 'B.Ed', institution: 'Example University', year: 2014 }] };
  const demoTeacher = accounts.get('teacher')!;
  const teachers = [await hire('Demo', 'Teacher', n++, { ...teaches, userId: demoTeacher.id, email: demoTeacher.email })];
  for (const [first, last] of [['Leela', 'Sample'], ['Farhan', 'Example'], ['Grace', 'Placeholder'], ['Suresh', 'Fixture']] as const) teachers.push(await hire(first, last, n++, teaches));

  const tuition = await FeeCategory.create({ name: 'Tuition' });
  const activity = await FeeCategory.create({ name: 'Activities' });
  let s = 0;
  for (let c = 1; c <= 5; c++) {
    const cls = await SchoolClass.create({ name: `Class ${c}`, code: `C${c}`, sortOrder: c });
    const taught = c <= 2 ? subjects.slice(0, 5) : subjects;
    await ClassSubject.bulkCreate(taught.map((x) => ({ classId: cls.id, subjectId: x.id })));
    const fee = await FeeStructure.create({ sessionId: session.id, classId: cls.id, name: 'Annual fees', totalAmount: `${20 + c * 2}000.00` });
    await FeeStructureItem.bulkCreate([{ structureId: fee.id, categoryId: tuition.id, amount: `${18 + c * 2}000.00` }, { structureId: fee.id, categoryId: activity.id, amount: '2000.00' }]);
    const y = session.startsOn.slice(0, 4);
    await FeeInstallment.bulkCreate([`${y}-05-10`, `${y}-10-10`].map((dueOn, i) => ({ structureId: fee.id, name: `Term ${i + 1}`, dueOn, amount: `${10 + c}000.00`, sortOrder: i })));
    for (const sectionName of c <= 3 ? ['A', 'B'] : ['A']) {
      const section = await Section.create({ classId: cls.id, name: sectionName, capacity: 40 });
      const own = teachers[(c * 2 + (sectionName === 'A' ? 0 : 1) - 2) % teachers.length]!;
      await TeacherAssignment.bulkCreate([{ sessionId: session.id, sectionId: section.id, subjectId: null, employeeId: own.id }, ...taught.map((x, i) => ({ sessionId: session.id, sectionId: section.id, subjectId: x.id, employeeId: (i === 1 ? own : teachers[(i + c) % teachers.length]!).id }))]);
      for (let roll = 1; roll <= 8; roll++, s++) {
        const [firstName, lastName] = [givenNames[s % givenNames.length]!, familyNames[(s * 3) % familyNames.length]!];
        // The first student of the school belongs to the demo student account, and to the demo parent together with a brother or sister.
        const student = await Student.create({
          firstName, lastName, fullName: `${firstName} ${lastName}`, admissionNumber: await nextNumber('admission', 'ADM', none), userId: s === 0 ? accounts.get('student')!.id : null, gender: s % 2 ? 'female' : 'male',
          dateOfBirth: `${Number(y) - 5 - c}-${String((s % 12) + 1).padStart(2, '0')}-15`, city: 'Exampleville', admittedOn: session.startsOn,
        });
        const enrollment = await StudentEnrollment.create({ studentId: student.id, sessionId: session.id, classId: cls.id, sectionId: section.id, rollNumber: String(roll), enrolledOn: session.startsOn });
        await student.update({ currentEnrollmentId: enrollment.id });
        const demoParent = accounts.get('parent')!;
        const isDemoFamily = s === 0 || s === 16;
        const parent = (isDemoFamily && (await Parent.findOne({ where: { userId: demoParent.id } }))) ||
          (await Parent.create(isDemoFamily ? { name: demoParent.name, phone: phone(1000), email: demoParent.email, userId: demoParent.id } : { name: `${givenNames[(s + 5) % givenNames.length]} ${lastName}`, phone: phone(1001 + s), email: `parent${s}@${domain}` }));
        await StudentParent.create({ studentId: student.id, parentId: parent.id, relation: s % 3 ? 'mother' : 'father', isPrimary: true });
      }
    }
    if (c <= 3) await StudentAdmission.create({ firstName: givenNames[c + 8]!, lastName: 'Applicant', fullName: `${givenNames[c + 8]} Applicant`, applicationNumber: await nextNumber('application', 'APP', none), sessionId: session.id, classId: cls.id, status: (['enquiry', 'applied', 'under_review'] as const)[c - 1], guardianName: 'Sample Guardian', guardianRelation: 'guardian', guardianPhone: phone(2000 + c) });
  }
  return true;
}
