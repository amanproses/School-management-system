import type { Model, ModelStatic } from 'sequelize';
import type { AuthContext } from '../../shared/auth-context.ts';
import { gridRegistry } from '../../shared/grid/export.ts';
import { visibleFields, type GridDefinition } from '../../shared/grid/grid.ts';

interface Dataset {
  /** The list route that is read. Its permission and record scope decide who sees what. */
  route: string;
  about: string;
  page: string | ((auth: AuthContext) => string);
  /**
   * Every field the assistant may read, filter or sort by. New columns stay out until they are added here.
   * Left out on purpose: salary, dates of birth, account status, licence numbers, and free text that may describe health, such as leave reasons.
   */
  fields: readonly string[];
  /** Values the list adds to a row beside its fields */
  extra?: readonly string[];
}
const student = ['fullName', 'admissionNumber'] as const;
const place = ['className', 'sectionName'] as const;

export const datasets: Record<string, Dataset> = {
  students: { route: '/students', page: '/app/students', about: 'Students and their current class', fields: [...student, ...place, 'rollNumber', 'sessionName', 'status', 'gender', 'phone', 'email', 'city', 'admittedOn'], extra: ['sectionId'] },
  parents: { route: '/parents', page: '/app/parents', about: 'Parents and guardians with the names of their children', fields: ['name', 'phone', 'email', 'occupation', 'city'], extra: ['children'] },
  admissions: { route: '/admissions', page: '/app/admissions', about: 'Admission enquiries and applications', fields: ['fullName', 'applicationNumber', 'status', 'className', 'sessionName', 'guardianName', 'guardianPhone', 'createdAt'] },
  staff: { route: '/employees', page: '/app/staff', about: 'Teachers and other staff', fields: ['fullName', 'employeeCode', 'isTeacher', 'departmentName', 'designationName', 'phone', 'email', 'status', 'joinedOn'] },
  teaching_assignments: { route: '/employees/assignments', page: '/app/staff/assignments', about: 'Which teacher teaches which subject in which section. No subject means class teacher', fields: [...place, 'subjectName', 'teacherName', 'sessionName'], extra: ['employeeId'] },
  staff_attendance: { route: '/employees/attendance', page: '/app/staff/attendance', about: 'Daily attendance of staff', fields: ['fullName', 'employeeCode', 'date', 'status', 'checkIn', 'checkOut'] },
  leave_requests: { route: '/leave', page: '/app/leave', about: 'Leave requests of staff. People without the right to view all leave see only their own', fields: ['employeeName', 'leaveTypeName', 'startsOn', 'endsOn', 'days', 'status', 'createdAt'] },
  student_attendance: { route: '/attendance', page: '/app/attendance', about: 'One row for each student and marked day. Days that were not marked have no row', fields: [...student, 'date', 'status', ...place], extra: ['studentId'] },
  homework: { route: '/homework', page: '/app/homework', about: 'Homework given to sections. Use get_details for the instructions and who handed it in', fields: ['title', 'subjectName', ...place, 'assignedOn', 'dueOn', 'teacherName', 'maxMarks'] },
  exams: { route: '/exams', page: '/app/exams', about: 'Examinations. Use get_details for the date sheet', fields: ['name', 'typeName', 'sessionName', 'startsOn', 'endsOn', 'status', 'publishedAt'] },
  mark_sheets: { route: '/exams/sheets', page: '/app/exams/marks', about: 'Progress of mark entry for each exam, subject and section', fields: ['examName', 'subjectName', ...place, 'date', 'maxMarks', 'status', 'submittedAt'] },
  results: { route: '/exams/report-cards', page: '/app/exams/results', about: 'Published report cards, one for each student and examination', fields: [...student, 'examName', ...place, 'total', 'maxTotal', 'percentage', 'grade', 'result'], extra: ['studentId'] },
  invoices: { route: '/fees/invoices', page: '/app/fees/invoices', about: 'Fee invoices. Balance is the money still owed, and is zero once paid, waived or cancelled', fields: ['invoiceNumber', ...student, 'className', 'sessionName', 'title', 'status', 'dueOn', 'issuedOn', 'total', 'discount', 'paid', 'balance'], extra: ['studentId'] },
  payments: { route: '/fees/payments', page: (auth) => (auth.canAny(['fee.collect', 'fee.refund']) ? '/app/fees/payments' : '/app/fees/invoices'), about: 'Money received. Money kept is amount minus refunded', fields: ['receiptNumber', ...student, 'paidOn', 'amount', 'method', 'refunded', 'unallocated'], extra: ['studentId'] },
  refunds: { route: '/fees/refunds', page: '/app/fees/payments', about: 'Money paid back', fields: ['receiptNumber', 'fullName', 'amount', 'status', 'createdAt'] },
  fee_discounts: { route: '/fees/discounts', page: '/app/fees/discounts', about: 'Discounts given to students', fields: [...student, 'name', 'kind', 'value', 'sessionName', 'isActive'] },
  fee_structures: { route: '/fee-setup/structures', page: '/app/fees/structures', about: 'Yearly fees of each class', fields: ['name', 'className', 'sessionName', 'totalAmount', 'isActive'] },
  books: { route: '/library/books', page: '/app/library', about: 'Library catalogue and available copies', fields: ['title', 'author', 'isbn', 'categoryName', 'shelfLocation', 'totalCopies', 'availableCopies', 'isActive'] },
  book_issues: { route: '/library/issues', page: '/app/library/issues', about: 'Borrowed books. Overdue means status issued with a due date before today', fields: ['title', 'accessionNumber', 'studentName', 'employeeName', 'issuedOn', 'dueOn', 'returnedOn', 'fineAmount', 'finePaid', 'status'] },
  vehicles: { route: '/transport/vehicles', page: '/app/transport', about: 'School vehicles', fields: ['registrationNumber', 'model', 'capacity', 'status', 'insuranceExpiresOn', 'fitnessExpiresOn'] },
  drivers: { route: '/transport/drivers', page: '/app/transport', about: 'Drivers', fields: ['name', 'phone', 'licenseExpiresOn', 'status'] },
  transport_routes: { route: '/transport/routes', page: '/app/transport', about: 'Bus routes', fields: ['name', 'vehicleNumber', 'driverName', 'monthlyFee', 'isActive'], extra: ['morningStart', 'afternoonStart'] },
  transport_stops: { route: '/transport/stops', page: '/app/transport', about: 'Stops of each route with pickup and drop times', fields: ['name', 'routeName', 'sortOrder', 'monthlyFee'], extra: ['pickupTime', 'dropTime'] },
  transport_students: { route: '/transport/assignments', page: '/app/transport', about: 'Students who use the bus', fields: [...student, 'sessionName', 'routeName', 'stopName', 'startsOn', 'status'], extra: ['studentId'] },
  announcements: { route: '/announcements', page: '/app/announcements', about: 'Announcements with their text', fields: ['title', 'category', 'status', 'authorName', 'publishedAt', 'expiresOn'], extra: ['body'] },
  sessions: { route: '/academics/sessions', page: '/app/academics/sessions', about: 'Academic years', fields: ['name', 'startsOn', 'endsOn', 'isCurrent', 'status'] },
  classes: { route: '/academics/classes', page: '/app/academics/classes', about: 'Classes with the names of their sections. Look here for the exact name of a class', fields: ['name', 'code', 'isActive'], extra: ['sections', 'subjectCount'] },
  sections: { route: '/academics/sections', page: '/app/academics/sections', about: 'Sections of each class. The id is the sectionId for get_timetable', fields: ['className', 'name', 'capacity', 'isActive'] },
  subjects: { route: '/academics/subjects', page: '/app/academics/subjects', about: 'Subjects', fields: ['name', 'code', 'type', 'isActive'] },
  schools: { route: '/platform/schools', page: '/app/platform/schools', about: 'Schools on the platform with their plan', fields: ['name', 'code', 'city', 'state', 'status', 'onboardingCompletedAt', 'createdAt'], extra: ['plan', 'subscriptionStatus', 'subscriptionEndsOn'] },
  school_applications: { route: '/platform/registrations', page: '/app/platform/applications', about: 'Schools that applied to join', fields: ['schoolName', 'city', 'state', 'board', 'expectedStudents', 'status', 'createdAt', 'reviewedAt'] },
  plans: { route: '/platform/plans', page: '/app/platform/plans', about: 'Subscription plans', fields: ['name', 'code', 'price', 'billingCycle', 'maxStudents', 'maxStaff', 'trialDays', 'isActive'] },
};

const gridOf = (dataset: Dataset) => {
  const grid = gridRegistry.get(dataset.route);
  if (!grid) throw new Error(`The assistant names a list that does not exist: ${dataset.route}`);
  return grid;
};
export const definitionOf = (name: string) => gridOf(datasets[name]!).def;
export const datasetsFor = (auth: AuthContext) => Object.keys(datasets).filter((name) => auth.canAny([gridOf(datasets[name]!).options.permission].flat()));
/** Fields on the list above that this user may see as well. */
export function fieldsFor(name: string, auth: AuthContext) {
  const visible = new Set(visibleFields(definitionOf(name), auth));
  return datasets[name]!.fields.filter((f) => visible.has(f));
}

/** The values an enum column accepts, read from the model, so a misspelt status is an error and not an empty answer. */
export function valuesOf(def: GridDefinition, key: string): string[] | undefined {
  const parts = (def.fields[key]!.path ?? key).split('.');
  const attribute = parts.pop()!;
  const model = parts.reduce<ModelStatic<Model>>((m, association) => m.associations[association]!.target, def.model);
  const isIn = model.getAttributes()[attribute as never] as { validate?: { isIn?: string[][] } } | undefined;
  return isIn?.validate?.isIn?.[0];
}
