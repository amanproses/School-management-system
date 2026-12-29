import { Decimal } from 'decimal.js';
import { Op } from 'sequelize';
import { tenantQuery } from '../../database/connection.ts';
import { AcademicSession, Book, BookIssue, Employee, EmployeeLeave, FeeInvoice, Homework, Payment, ReportCard, Student, StudentAdmission, StudentTransport, TransportRoute, Vehicle } from '../../database/models/index.ts';
import type { AuthContext } from '../../shared/auth-context.ts';
import { today } from '../../shared/person.ts';
import { attendanceRate } from '../attendance/attendance.service.ts';
import { refreshOverdue } from '../fees/billing.service.ts';
import { currentSession } from '../students/student-scope.ts';
import type { ReportTable } from './reports.files.ts';

export const REPORT_TYPES = ['academic', 'financial', 'administrative'] as const;
type ReportType = (typeof REPORT_TYPES)[number];

export async function overview(auth: AuthContext) {
  const session = await AcademicSession.findOne({ where: { isCurrent: true } });
  const d = today();
  const data: Record<string, unknown> = { session: session ? { id: session.id, name: session.name } : null, today: d };

  if (auth.can('student.view_all') || auth.can('reports.administrative')) {
    const [students, staff, pendingAdmissions, pendingLeaves] = await Promise.all([
      Student.count({ where: { status: 'active' } }),
      Employee.count({ where: { status: 'active' } }),
      StudentAdmission.count({ where: { status: { [Op.in]: ['enquiry', 'applied', 'under_review'] } } }),
      EmployeeLeave.count({ where: { status: 'pending' } }),
    ]);
    data.people = { students, staff, pendingAdmissions, pendingLeaves };
  }
  if (auth.can('attendance.view_all') || auth.can('reports.view')) {
    const rows = await tenantQuery<{ status: string; count: number }>('SELECT status, COUNT(id) AS count FROM student_attendance WHERE school_id = :schoolId AND date = :date GROUP BY status', { date: d });
    const counts = Object.fromEntries(rows.map((r) => [r.status, Number(r.count)]));
    const { total, percent } = attendanceRate(counts);
    data.attendanceToday = { marked: total, present: (counts.present ?? 0) + (counts.late ?? 0) + (counts.half_day ?? 0), absent: counts.absent ?? 0, leave: counts.leave ?? 0, rate: percent };
  }
  if (auth.can('fee.collect') || auth.can('reports.financial')) {
    const monthStart = `${d.slice(0, 7)}-01`;
    await refreshOverdue();
    // Money that was paid back does not count as collected.
    const collected = async (where: { paidOn: string | { [Op.gte]: string } }) => new Decimal((await Payment.sum('amount', { where })) || 0).minus((await Payment.sum('refunded', { where })) || 0);
    const [outstanding, overdue, collectedMonth, collectedToday] = await Promise.all([
      FeeInvoice.sum('balance', { where: { status: { [Op.in]: ['pending', 'partially_paid', 'overdue'] } } }),
      FeeInvoice.sum('balance', { where: { status: 'overdue' } }),
      collected({ paidOn: { [Op.gte]: monthStart } }),
      collected({ paidOn: d }),
    ]);
    data.fees = {
      outstanding: new Decimal(outstanding || 0).toFixed(2),
      overdue: new Decimal(overdue || 0).toFixed(2),
      collectedMonth: collectedMonth.toFixed(2),
      collectedToday: collectedToday.toFixed(2),
    };
  }
  if (auth.can('library.view') && (auth.can('library.manage') || auth.can('library.issue'))) {
    const [books, issued, overdueBooks] = await Promise.all([
      Book.sum('totalCopies'),
      BookIssue.count({ where: { status: 'issued' } }),
      BookIssue.count({ where: { status: 'issued', dueOn: { [Op.lt]: d } } }),
    ]);
    data.library = { totalCopies: Number(books || 0), issued, overdue: overdueBooks };
  }
  if (auth.can('transport.manage')) {
    const [vehicles, routes, riders] = await Promise.all([
      Vehicle.count({ where: { status: 'active' } }),
      TransportRoute.count({ where: { isActive: true } }),
      StudentTransport.count({ where: { status: 'active' } }),
    ]);
    data.transport = { vehicles, routes, riders };
  }
  return data;
}

export async function academicReport() {
  const attendanceByClass = await tenantQuery<{ className: string; marked: number; present: number; absent: number; late: number; halfDay: number }>(`
    SELECT c.name AS className,
      COUNT(sa.id) AS marked,
      SUM(CASE WHEN sa.status = 'present' THEN 1 ELSE 0 END) AS present,
      SUM(CASE WHEN sa.status = 'absent' THEN 1 ELSE 0 END) AS absent,
      SUM(CASE WHEN sa.status = 'late' THEN 1 ELSE 0 END) AS late,
      SUM(CASE WHEN sa.status = 'half_day' THEN 1 ELSE 0 END) AS halfDay
    FROM student_attendance sa
    JOIN sections s ON s.school_id = sa.school_id AND s.id = sa.section_id
    JOIN classes c ON c.school_id = s.school_id AND c.id = s.class_id
    WHERE sa.school_id = :schoolId AND sa.session_id = :sessionId
    GROUP BY c.id, c.name, c.sort_order
    ORDER BY c.sort_order ASC, c.name ASC
  `, { sessionId: (await currentSession())?.id ?? '' });

  const examPerformance = await tenantQuery<{ examName: string; students: number; avgPercentage: string; passCount: number; failCount: number }>(`
    SELECT e.name AS examName,
      COUNT(rc.id) AS students,
      ROUND(AVG(rc.percentage), 2) AS avgPercentage,
      SUM(CASE WHEN rc.result = 'pass' THEN 1 ELSE 0 END) AS passCount,
      SUM(CASE WHEN rc.result = 'fail' THEN 1 ELSE 0 END) AS failCount
    FROM report_cards rc
    JOIN examinations e ON e.school_id = rc.school_id AND e.id = rc.examination_id
    WHERE rc.school_id = :schoolId AND rc.is_current = 1
    GROUP BY e.id, e.name, e.starts_on
    ORDER BY e.starts_on DESC
  `);

  const homeworkTotal = await Homework.count();
  const reportCardsTotal = await ReportCard.count({ where: { isCurrent: true } });

  return {
    attendanceByClass: attendanceByClass.map((r) => ({
      ...r, marked: Number(r.marked), present: Number(r.present), absent: Number(r.absent), late: Number(r.late), halfDay: Number(r.halfDay),
      rate: Number(r.marked) ? Math.round(((Number(r.present) + Number(r.late) + Number(r.halfDay) / 2) / Number(r.marked)) * 1000) / 10 : 0,
    })),
    examPerformance: examPerformance.map((r) => ({
      ...r, students: Number(r.students), avgPercentage: Number(r.avgPercentage), passCount: Number(r.passCount), failCount: Number(r.failCount),
      passRate: Number(r.students) ? Math.round((Number(r.passCount) / Number(r.students)) * 1000) / 10 : 0,
    })),
    summary: { homeworkTotal, reportCardsTotal },
  };
}

export async function financialReport() {
  await refreshOverdue();
  const totals = await tenantQuery<{ billed: string; discount: string; paid: string; balance: string; overdue: string }>(`
    SELECT
      COALESCE(SUM(subtotal), 0) AS billed,
      COALESCE(SUM(discount), 0) AS discount,
      COALESCE(SUM(paid), 0) AS paid,
      COALESCE(SUM(CASE WHEN status IN ('pending','partially_paid','overdue') THEN balance ELSE 0 END), 0) AS balance,
      COALESCE(SUM(CASE WHEN status = 'overdue' THEN balance ELSE 0 END), 0) AS overdue
    FROM student_fee_invoices
    WHERE school_id = :schoolId AND status NOT IN ('cancelled','waived')
  `);
  const byMethod = await tenantQuery<{ method: string; count: number; total: string }>(`
    SELECT method, COUNT(id) AS count, COALESCE(SUM(amount - refunded), 0) AS total
    FROM payments
    WHERE school_id = :schoolId
    GROUP BY method
    ORDER BY total DESC
  `);
  const byMonth = await tenantQuery<{ month: string; total: string }>(`
    SELECT DATE_FORMAT(paid_on, '%Y-%m') AS month, COALESCE(SUM(amount - refunded), 0) AS total
    FROM payments
    WHERE school_id = :schoolId
    GROUP BY DATE_FORMAT(paid_on, '%Y-%m')
    ORDER BY month DESC
    LIMIT 12
  `);
  const byClass = await tenantQuery<{ className: string; billed: string; paid: string; balance: string }>(`
    SELECT c.name AS className,
      COALESCE(SUM(i.total), 0) AS billed,
      COALESCE(SUM(i.paid), 0) AS paid,
      COALESCE(SUM(CASE WHEN i.status IN ('pending','partially_paid','overdue') THEN i.balance ELSE 0 END), 0) AS balance
    FROM student_fee_invoices i
    JOIN classes c ON c.school_id = i.school_id AND c.id = i.class_id
    WHERE i.school_id = :schoolId AND i.status NOT IN ('cancelled','waived')
    GROUP BY c.id, c.name, c.sort_order
    ORDER BY c.sort_order ASC, c.name ASC
  `);
  return {
    totals: totals[0] ?? { billed: '0.00', discount: '0.00', paid: '0.00', balance: '0.00', overdue: '0.00' },
    byMethod: byMethod.map((r) => ({ ...r, count: Number(r.count), total: new Decimal(r.total).toFixed(2) })),
    byMonth: byMonth.reverse().map((r) => ({ ...r, total: new Decimal(r.total).toFixed(2) })),
    byClass: byClass.map((r) => ({ ...r, billed: new Decimal(r.billed).toFixed(2), paid: new Decimal(r.paid).toFixed(2), balance: new Decimal(r.balance).toFixed(2) })),
  };
}

export async function administrativeReport() {
  const studentsByClass = await tenantQuery<{ className: string; total: number; male: number; female: number }>(`
    SELECT c.name AS className,
      COUNT(s.id) AS total,
      SUM(CASE WHEN s.gender = 'male' THEN 1 ELSE 0 END) AS male,
      SUM(CASE WHEN s.gender = 'female' THEN 1 ELSE 0 END) AS female
    FROM student_enrollments e
    JOIN students s ON s.school_id = e.school_id AND s.id = e.student_id AND s.deleted_at IS NULL AND s.status = 'active'
    JOIN classes c ON c.school_id = e.school_id AND c.id = e.class_id
    WHERE e.school_id = :schoolId AND e.status = 'active'
    GROUP BY c.id, c.name, c.sort_order
    ORDER BY c.sort_order ASC, c.name ASC
  `);
  const staffByDepartment = await tenantQuery<{ department: string; count: number }>(`
    SELECT COALESCE(d.name, 'Unassigned') AS department, COUNT(e.id) AS count
    FROM employees e
    LEFT JOIN departments d ON d.school_id = e.school_id AND d.id = e.department_id
    WHERE e.school_id = :schoolId AND e.deleted_at IS NULL AND e.status = 'active'
    GROUP BY d.id, d.name
    ORDER BY count DESC
  `);
  const admissionsByStatus = await tenantQuery<{ status: string; count: number }>(`
    SELECT status, COUNT(id) AS count
    FROM student_admissions
    WHERE school_id = :schoolId
    GROUP BY status
    ORDER BY count DESC
  `);
  const transportByRoute = await tenantQuery<{ route: string; vehicle: string | null; seats: number | null; riders: number }>(`
    SELECT r.name AS route, v.registration_number AS vehicle, v.capacity AS seats, COUNT(t.id) AS riders
    FROM transport_routes r
    LEFT JOIN vehicles v ON v.school_id = r.school_id AND v.id = r.vehicle_id
    LEFT JOIN student_transport t ON t.school_id = r.school_id AND t.route_id = r.id AND t.status = 'active'
    WHERE r.school_id = :schoolId AND r.is_active = 1
    GROUP BY r.id, r.name, v.registration_number, v.capacity
    ORDER BY r.name ASC
  `);
  const [libraryBooks, libraryIssued, libraryOverdue, transportVehicles, transportRoutes, transportRiders] = await Promise.all([
    Book.sum('totalCopies'),
    BookIssue.count({ where: { status: 'issued' } }),
    BookIssue.count({ where: { status: 'issued', dueOn: { [Op.lt]: today() } } }),
    Vehicle.count({ where: { status: 'active' } }),
    TransportRoute.count({ where: { isActive: true } }),
    StudentTransport.count({ where: { status: 'active' } }),
  ]);
  return {
    studentsByClass: studentsByClass.map((r) => ({ ...r, total: Number(r.total), male: Number(r.male), female: Number(r.female) })),
    staffByDepartment: staffByDepartment.map((r) => ({ ...r, count: Number(r.count) })),
    admissionsByStatus: admissionsByStatus.map((r) => ({ ...r, count: Number(r.count) })),
    transportByRoute: transportByRoute.map((r) => ({ ...r, riders: Number(r.riders) })),
    library: { totalCopies: Number(libraryBooks || 0), issued: libraryIssued, overdue: libraryOverdue },
    transport: { vehicles: transportVehicles, routes: transportRoutes, riders: transportRiders },
  };
}

const label = (v: string) => v.replaceAll('_', ' ').replace(/^./, (m) => m.toUpperCase());
/** The same tables for every file format. */
export async function reportTables(type: ReportType): Promise<ReportTable[]> {
  if (type === 'academic') {
    const d = await academicReport();
    return [
      { title: 'Attendance by class', columns: ['Class', 'Marked', 'Present', 'Absent', 'Late', 'Half day', 'Rate %'], rows: d.attendanceByClass.map((x) => [x.className, x.marked, x.present, x.absent, x.late, x.halfDay, x.rate]) },
      { title: 'Examination results', columns: ['Examination', 'Students', 'Average %', 'Passed', 'Failed', 'Pass rate %'], rows: d.examPerformance.map((x) => [x.examName, x.students, x.avgPercentage, x.passCount, x.failCount, x.passRate]) },
    ];
  }
  if (type === 'financial') {
    const d = await financialReport();
    return [
      { title: 'Fees by class', columns: ['Class', 'Billed', 'Paid', 'Balance'], rows: d.byClass.map((x) => [x.className, Number(x.billed), Number(x.paid), Number(x.balance)]), money: true },
      { title: 'Collection by month', columns: ['Month', 'Collected'], rows: d.byMonth.map((x) => [x.month, Number(x.total)]), money: true },
      { title: 'Collection by method', columns: ['Method', 'Collected', 'Payments'], rows: d.byMethod.map((x) => [label(x.method), Number(x.total), x.count]), money: [1] },
    ];
  }
  const d = await administrativeReport();
  return [
    { title: 'Students by class', columns: ['Class', 'Total', 'Boys', 'Girls'], rows: d.studentsByClass.map((x) => [x.className, x.total, x.male, x.female]) },
    { title: 'Staff by department', columns: ['Department', 'Staff'], rows: d.staffByDepartment.map((x) => [x.department, x.count]) },
    { title: 'Admissions', columns: ['Status', 'Applications'], rows: d.admissionsByStatus.map((x) => [label(x.status), x.count]) },
    { title: 'Transport routes', columns: ['Route', 'Vehicle', 'Seats', 'Students'], rows: d.transportByRoute.map((x) => [x.route, x.vehicle, x.seats, x.riders]) },
  ];
}
