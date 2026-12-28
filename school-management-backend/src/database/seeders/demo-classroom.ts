import { AcademicSession, Employee, Homework, HomeworkSubmission, Room, SchoolClass, Section, Student, StudentAttendance, StudentEnrollment, TeacherAssignment, TimetableEntry, TimetablePeriod } from '../models/index.ts';

const shift = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
const weekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();

/** Periods, a clash-free timetable, three weeks of attendance and some homework. Runs once for each school. */
export async function seedDemoClassroom() {
  const session = await AcademicSession.findOne({ where: { isCurrent: true } });
  if (!session || (await TimetablePeriod.count()) > 0) return false;
  const times = [['Period 1', '08:00', '08:45'], ['Period 2', '08:45', '09:30'], ['Period 3', '09:30', '10:15'], ['Break', '10:15', '10:35'], ['Period 4', '10:35', '11:20'], ['Period 5', '11:20', '12:05'], ['Period 6', '12:05', '12:50']];
  const periods = [];
  for (const [name, startsAt, endsAt] of times) periods.push(await TimetablePeriod.create({ name: name!, startsAt: `${startsAt}:00`, endsAt: `${endsAt}:00`, isBreak: name === 'Break' }));
  const assignments = (await TeacherAssignment.findAll({ where: { sessionId: session.id } })).filter((a) => a.subjectId);
  const seeded = new Set((await SchoolClass.findAll({ where: { code: ['C1', 'C2', 'C3', 'C4', 'C5'] } })).map((c) => c.id));
  const sections = (await Section.findAll({ order: [['createdAt', 'ASC']] })).filter((s) => seeded.has(s.classId) && assignments.some((a) => a.sectionId === s.id));
  const rooms = await Room.findAll({ order: [['name', 'ASC']] });
  const lessons = [];
  for (let day = 1; day <= 5; day++)
    for (const [i, period] of periods.filter((p) => !p.isBreak).entries()) {
      const busy = new Set<string>();
      for (const [k, section] of sections.entries()) {
        const own = assignments.filter((a) => a.sectionId === section.id);
        const pick = own.map((_, n) => own[(n + i + day + k) % own.length]!).find((a) => !busy.has(a.employeeId));
        if (!pick) continue;
        busy.add(pick.employeeId);
        lessons.push({ sessionId: session.id, sectionId: section.id, dayOfWeek: day, periodId: period.id, subjectId: pick.subjectId!, employeeId: pick.employeeId, roomId: rooms[busy.size - 1]?.id ?? null });
      }
    }
  await TimetableEntry.bulkCreate(lessons);

  const enrollments = await StudentEnrollment.findAll({ where: { sessionId: session.id, sectionId: sections.map((s) => s.id), status: 'active' } });
  const days = Array.from({ length: 21 }, (_, i) => shift(-1 - i)).filter((d) => ![0, 6].includes(weekday(d)) && d >= session.startsOn);
  const status = (n: number) => (n % 17 === 0 ? 'absent' : n % 23 === 0 ? 'late' : n % 41 === 0 ? 'leave' : n % 53 === 0 ? 'half_day' : 'present');
  await StudentAttendance.bulkCreate(days.flatMap((date, d) => enrollments.filter((e) => e.enrolledOn <= date).map((e, i) => ({ studentId: e.studentId, sessionId: session.id, sectionId: e.sectionId, date, status: status(i * 3 + d * 7 + 1) }) as const)));

  const authors = new Map((await Employee.findAll()).map((e) => [e.id, e.userId]));
  const fallback = [...authors.values()].find(Boolean)!;
  const tasks = [['Practice worksheet', 3], ['Read the next chapter', 5], ['Revision questions', -4]] as const;
  for (const section of sections) {
    const own = assignments.filter((a) => a.sectionId === section.id);
    for (const [i, [title, due]] of tasks.entries()) {
      const a = own[i % own.length]!;
      const work = await Homework.create({ sessionId: session.id, sectionId: section.id, subjectId: a.subjectId!, createdBy: authors.get(a.employeeId) ?? fallback, title, instructions: 'Write your answers in full sentences.', assignedOn: shift(due - 6), dueOn: shift(due), maxMarks: '20' });
      const students = await Student.findAll({ where: { id: enrollments.filter((e) => e.sectionId === section.id).map((e) => e.studentId) }, order: [['admissionNumber', 'ASC']] });
      if (due < 0) await HomeworkSubmission.bulkCreate(students.slice(0, 5).map((s, n) => ({ homeworkId: work.id, studentId: s.id, answer: 'Sample answer', submittedAt: new Date(Date.now() - 5 * 86_400_000), ...(n < 3 ? { status: 'graded' as const, marks: String(14 + n), feedback: 'Good work', reviewedAt: new Date() } : {}) })));
    }
  }
  return true;
}
