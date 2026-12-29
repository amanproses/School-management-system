import { c, defineModel } from '../define.ts';
import { AcademicSession } from './academic.ts';
import { User } from './core.ts';
import { Employee, Student } from './people.ts';

const required = { tenancy: 'required' } as const;

export const COPY_STATUS = ['available', 'issued', 'lost', 'damaged'] as const;
export const ISSUE_STATUS = ['issued', 'returned', 'lost'] as const;
export const VEHICLE_STATUS = ['active', 'maintenance', 'inactive'] as const;
export const DRIVER_STATUS = ['active', 'inactive'] as const;
export const TRANSPORT_STATUS = ['active', 'ended'] as const;
export const ANNOUNCEMENT_CATEGORY = ['general', 'academic', 'event', 'holiday', 'urgent'] as const;
export const ANNOUNCEMENT_STATUS = ['draft', 'published', 'archived'] as const;
export const TARGET_TYPE = ['role', 'class', 'section', 'user'] as const;

export const BookCategory = defineModel('BookCategory', 'book_categories', {
  name: c.str(80), description: c.opt(c.str(255)),
}, required);

export const Book = defineModel('Book', 'books', {
  categoryId: c.opt(c.ref()), title: c.str(180), author: c.str(160),
  isbn: c.opt(c.str(32)), publisher: c.opt(c.str(120)), edition: c.opt(c.str(40)),
  publicationYear: c.opt(c.int()), shelfLocation: c.opt(c.str(60)),
  totalCopies: c.def(c.int(), 0), availableCopies: c.def(c.int(), 0), isActive: c.bool(true),
}, { tenancy: 'required', paranoid: true });

export const BookCopy = defineModel('BookCopy', 'book_copies', {
  bookId: c.ref(), accessionNumber: c.str(40),
  status: c.oneOf(COPY_STATUS, 'available'), conditionNote: c.opt(c.str(255)),
}, required);

export const BookIssue = defineModel('BookIssue', 'book_issues', {
  copyId: c.ref(), bookId: c.ref(),
  studentId: c.opt(c.ref()), employeeId: c.opt(c.ref()),
  issuedBy: c.ref(), issuedOn: c.date(), dueOn: c.date(),
  returnedOn: c.opt(c.date()), returnedTo: c.opt(c.ref()),
  fineAmount: c.def(c.dec(10, 2), '0.00'), finePaid: c.bool(false),
  status: c.oneOf(ISSUE_STATUS, 'issued'), note: c.opt(c.str(255)),
}, required);

export const Vehicle = defineModel('Vehicle', 'vehicles', {
  registrationNumber: c.str(40), model: c.opt(c.str(100)),
  capacity: c.int(), status: c.oneOf(VEHICLE_STATUS, 'active'),
  insuranceExpiresOn: c.opt(c.date()), fitnessExpiresOn: c.opt(c.date()), notes: c.opt(c.str(255)),
}, required);

export const Driver = defineModel('Driver', 'drivers', {
  name: c.str(120), phone: c.str(30),
  licenseNumber: c.str(60), licenseExpiresOn: c.opt(c.date()),
  address: c.opt(c.str(255)), status: c.oneOf(DRIVER_STATUS, 'active'),
}, required);

export const TransportRoute = defineModel('TransportRoute', 'transport_routes', {
  name: c.str(120), vehicleId: c.opt(c.ref()), driverId: c.opt(c.ref()),
  monthlyFee: c.def(c.dec(10, 2), '0.00'), morningStart: c.opt(c.time()), afternoonStart: c.opt(c.time()),
  isActive: c.bool(true),
}, required);

export const TransportStop = defineModel('TransportStop', 'transport_stops', {
  routeId: c.ref(), name: c.str(120),
  pickupTime: c.opt(c.time()), dropTime: c.opt(c.time()),
  sortOrder: c.def(c.int(), 0), monthlyFee: c.opt(c.dec(10, 2)),
}, required);

export const StudentTransport = defineModel('StudentTransport', 'student_transport', {
  studentId: c.ref(), sessionId: c.ref(), routeId: c.ref(), stopId: c.ref(),
  startsOn: c.date(), endsOn: c.opt(c.date()),
  status: c.oneOf(TRANSPORT_STATUS, 'active'),
}, required);

export const Announcement = defineModel('Announcement', 'announcements', {
  title: c.str(180), body: c.text(),
  category: c.oneOf(ANNOUNCEMENT_CATEGORY, 'general'),
  targetAll: c.bool(true),
  publishedAt: c.opt(c.at()), expiresOn: c.opt(c.date()),
  status: c.oneOf(ANNOUNCEMENT_STATUS, 'draft'), sendEmail: c.bool(false),
  createdBy: c.ref(),
}, required);

export const AnnouncementTarget = defineModel('AnnouncementTarget', 'announcement_targets', {
  announcementId: c.ref(), targetType: c.oneOf(TARGET_TYPE),
  targetId: c.opt(c.ref()), targetRole: c.opt(c.str(60)),
}, required);

export const Notification = defineModel('Notification', 'notifications', {
  userId: c.ref(), title: c.str(180), body: c.str(500),
  category: c.def(c.str(40), 'general'), href: c.opt(c.str(255)),
  readAt: c.opt(c.at()),
}, required);

Book.belongsTo(BookCategory, { as: 'category', foreignKey: 'categoryId' });
Book.hasMany(BookCopy, { as: 'copies', foreignKey: 'bookId' });
BookCopy.belongsTo(Book, { as: 'book', foreignKey: 'bookId' });
BookIssue.belongsTo(BookCopy, { as: 'copy', foreignKey: 'copyId' });
BookIssue.belongsTo(Book, { as: 'book', foreignKey: 'bookId' });
BookIssue.belongsTo(Student, { as: 'student', foreignKey: 'studentId' });
BookIssue.belongsTo(Employee, { as: 'employee', foreignKey: 'employeeId' });
BookIssue.belongsTo(User, { as: 'issuer', foreignKey: 'issuedBy' });

TransportRoute.belongsTo(Vehicle, { as: 'vehicle', foreignKey: 'vehicleId' });
TransportRoute.belongsTo(Driver, { as: 'driver', foreignKey: 'driverId' });
TransportRoute.hasMany(TransportStop, { as: 'stops', foreignKey: 'routeId' });
TransportStop.belongsTo(TransportRoute, { as: 'route', foreignKey: 'routeId' });
StudentTransport.belongsTo(Student, { as: 'student', foreignKey: 'studentId' });
StudentTransport.belongsTo(AcademicSession, { as: 'session', foreignKey: 'sessionId' });
StudentTransport.belongsTo(TransportRoute, { as: 'route', foreignKey: 'routeId' });
StudentTransport.belongsTo(TransportStop, { as: 'stop', foreignKey: 'stopId' });

Announcement.belongsTo(User, { as: 'author', foreignKey: 'createdBy' });
Announcement.hasMany(AnnouncementTarget, { as: 'targets', foreignKey: 'announcementId' });
Notification.belongsTo(User, { as: 'user', foreignKey: 'userId' });
