import { Decimal } from 'decimal.js';
import { Op } from 'sequelize';
import { tenantQuery } from '../../database/connection.ts';
import { AcademicSession, Book, BookIssue, Employee, EmployeeLeave, FeeInvoice, Homework, Payment, ReportCard, Student, StudentAdmission, StudentAttendance, StudentTransport, TransportRoute, Vehicle } from '../../database/models/index.ts';
import type { AuthContext } from '../../shared/auth-context.ts';
import { today } from '../../shared/person.ts';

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
    const rows = await StudentAttendance.findAll({ where: { date: d }, attributes: ['status'] });
    const present = rows.filter((r) => r.status === 'present' || r.status === 'late').length;
    data.attendanceToday = { marked: rows.length, present, absent: rows.filter((r) => r.status === 'absent').length, rate: rows.length ? Math.round((present / rows.length) * 100) : null };
  }
  if (auth.can('fee.collect') || auth.can('reports.financial')) {
    const monthStart = `${d.slice(0, 7)}-01`;
    const [outstanding, overdue, collectedMonth, collectedToday] = await Promise.all([
      FeeInvoice.sum('balance', { where: { status: { [Op.in]: ['pending', 'partially_paid', 'overdue'] } } }),
      FeeInvoice.sum('balance', { where: { status: 'overdue' } }),
      Payment.sum('amount', { where: { paidOn: { [Op.gte]: monthStart } } }),
      Payment.sum('amount', { where: { paidOn: d } }),
    ]);
    data.fees = {
      outstanding: new Decimal(outstanding || 0).toFixed(2),
      overdue: new Decimal(overdue || 0).toFixed(2),
      collectedMonth: new Decimal(collectedMonth || 0).toFixed(2),
      collectedToday: new Decimal(collectedToday || 0).toFixed(2),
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
  const attendanceByClass = await tenantQuery<{ className: string; marked: number; present: number; absent: number; late: number }>(`
    SELECT c.name AS className,
      COUNT(sa.id) AS marked,
      SUM(CASE WHEN sa.status = 'present' THEN 1 ELSE 0 END) AS present,
      SUM(CASE WHEN sa.status = 'absent' THEN 1 ELSE 0 END) AS absent,
      SUM(CASE WHEN sa.status = 'late' THEN 1 ELSE 0 END) AS late
    FROM student_attendance sa
    JOIN sections s ON s.school_id = sa.school_id AND s.id = sa.section_id
    JOIN classes c ON c.school_id = s.school_id AND c.id = s.class_id
    WHERE sa.school_id = :schoolId
    GROUP BY c.id, c.name, c.sort_order
    ORDER BY c.sort_order ASC, c.name ASC
  `);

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
      ...r, marked: Number(r.marked), present: Number(r.present), absent: Number(r.absent), late: Number(r.late),
      rate: Number(r.marked) ? Math.round(((Number(r.present) + Number(r.late)) / Number(r.marked)) * 1000) / 10 : 0,
    })),
    examPerformance: examPerformance.map((r) => ({
      ...r, students: Number(r.students), avgPercentage: Number(r.avgPercentage), passCount: Number(r.passCount), failCount: Number(r.failCount),
      passRate: Number(r.students) ? Math.round((Number(r.passCount) / Number(r.students)) * 1000) / 10 : 0,
    })),
    summary: { homeworkTotal, reportCardsTotal },
  };
}

export async function financialReport() {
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
    library: { totalCopies: Number(libraryBooks || 0), issued: libraryIssued, overdue: libraryOverdue },
    transport: { vehicles: transportVehicles, routes: transportRoutes, riders: transportRiders },
  };
}

export function toCsv(headers: string[], rows: (string | number | null | undefined)[][]) {
  const esc = (v: unknown) => {
    const s = v === null || v === undefined ? '' : String(v);
    const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
    return /[",\n\r]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
  };
  return [headers.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))].join('\r\n');
}
