import { AcademicSession, Announcement, Book, BookCategory, BookCopy, BookIssue, Driver, Notification, Student, StudentTransport, TransportRoute, TransportStop, User, Vehicle } from '../models/index.ts';

const shift = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

/** Library books, transport routes/stops, announcements and notifications for demo schools. Repeatable. */
export async function seedDemoOperations() {
  const session = await AcademicSession.findOne({ where: { isCurrent: true } });
  const admin = await User.findOne({ where: { name: 'Demo School Admin' } });
  const librarian = await User.findOne({ where: { name: 'Demo Librarian' } });
  if (!session || !admin || (await Book.count()) > 0) return false;

  const [fiction, science, reference] = await Promise.all([
    BookCategory.create({ name: 'Fiction', description: 'Stories and novels' }),
    BookCategory.create({ name: 'Science', description: 'Physics, chemistry and biology' }),
    BookCategory.create({ name: 'Reference', description: 'Dictionaries and encyclopedias' }),
  ]);

  const books = await Promise.all([
    Book.create({ categoryId: science.id, title: 'Concepts of Physics', author: 'H. C. Verma', isbn: '9788177091878', publisher: 'Bharati Bhawan', shelfLocation: 'S-01', totalCopies: 3, availableCopies: 2 }),
    Book.create({ categoryId: fiction.id, title: 'Malgudi Days', author: 'R. K. Narayan', isbn: '9788185986173', publisher: 'Indian Thought', shelfLocation: 'F-04', totalCopies: 2, availableCopies: 2 }),
    Book.create({ categoryId: reference.id, title: 'Oxford School Dictionary', author: 'Oxford University Press', isbn: '9780192747105', publisher: 'OUP', shelfLocation: 'R-01', totalCopies: 2, availableCopies: 2 }),
  ]);
  const copy1 = await BookCopy.create({ bookId: books[0]!.id, accessionNumber: 'ACC00001', status: 'issued' });
  await BookCopy.bulkCreate([
    { bookId: books[0]!.id, accessionNumber: 'ACC00002', status: 'available' },
    { bookId: books[0]!.id, accessionNumber: 'ACC00003', status: 'available' },
    { bookId: books[1]!.id, accessionNumber: 'ACC00004', status: 'available' },
    { bookId: books[1]!.id, accessionNumber: 'ACC00005', status: 'available' },
    { bookId: books[2]!.id, accessionNumber: 'ACC00006', status: 'available' },
    { bookId: books[2]!.id, accessionNumber: 'ACC00007', status: 'available' },
  ]);

  const students = await Student.findAll({ order: [['createdAt', 'ASC']], limit: 8 });
  if (students[0]) {
    await BookIssue.create({
      copyId: copy1.id, bookId: books[0]!.id, studentId: students[0].id,
      issuedBy: (librarian ?? admin).id, issuedOn: shift(-5), dueOn: shift(9), status: 'issued',
    });
  }

  const [bus1, bus2] = await Promise.all([
    Vehicle.create({ registrationNumber: 'MH-12-AB-1001', model: 'Tata Starbus', capacity: 32, status: 'active', insuranceExpiresOn: shift(180), fitnessExpiresOn: shift(240) }),
    Vehicle.create({ registrationNumber: 'MH-12-CD-2002', model: 'Ashok Leyland Sunshine', capacity: 28, status: 'active', insuranceExpiresOn: shift(120), fitnessExpiresOn: shift(200) }),
  ]);
  const [d1, d2] = await Promise.all([
    Driver.create({ name: 'Ramesh Kumar', phone: '+91 9000099001', licenseNumber: 'DL-2020-1001', licenseExpiresOn: shift(365) }),
    Driver.create({ name: 'Sandeep Nair', phone: '+91 9000099002', licenseNumber: 'DL-2021-2002', licenseExpiresOn: shift(300) }),
  ]);
  const [routeA, routeB] = await Promise.all([
    TransportRoute.create({ name: 'North Loop', vehicleId: bus1.id, driverId: d1.id, monthlyFee: '1200.00', morningStart: '07:15:00', afternoonStart: '14:30:00' }),
    TransportRoute.create({ name: 'South Express', vehicleId: bus2.id, driverId: d2.id, monthlyFee: '1400.00', morningStart: '07:05:00', afternoonStart: '14:30:00' }),
  ]);
  const stop1 = await TransportStop.create({ routeId: routeA.id, name: 'Green Park Gate', pickupTime: '07:25:00', dropTime: '14:45:00', sortOrder: 1 });
  const stop2 = await TransportStop.create({ routeId: routeA.id, name: 'Central Square', pickupTime: '07:40:00', dropTime: '15:00:00', sortOrder: 2 });
  const stop3 = await TransportStop.create({ routeId: routeB.id, name: 'Lakeview Colony', pickupTime: '07:20:00', dropTime: '14:50:00', sortOrder: 1 });

  for (let i = 0; i < Math.min(students.length, 5); i++) {
    const s = students[i]!;
    const [route, stop] = i < 2 ? [routeA, stop1] : i === 2 ? [routeA, stop2] : [routeB, stop3];
    await StudentTransport.create({ studentId: s.id, sessionId: session.id, routeId: route.id, stopId: stop.id, startsOn: session.startsOn, status: 'active' });
  }

  const a1 = await Announcement.create({
    title: 'Annual Sports Day next month',
    body: 'Parents are invited to the Annual Sports Day on the school ground. Students should report in house uniform by 8:30 AM.',
    category: 'event', targetAll: true, status: 'published', publishedAt: new Date(), createdBy: admin.id,
  });
  const a2 = await Announcement.create({
    title: 'Parent-Teacher Meeting',
    body: 'The term Parent-Teacher Meeting will be held this Saturday from 9:00 AM to 1:00 PM in the respective classrooms.',
    category: 'academic', targetAll: true, status: 'published', publishedAt: new Date(), createdBy: admin.id,
  });
  const users = await User.findAll({ where: { status: 'active' }, attributes: ['id'] });
  await Notification.bulkCreate(users.flatMap((u) => [
    { userId: u.id, title: a1.title, body: a1.body, category: a1.category, href: `/app/announcements/${a1.id}` },
    { userId: u.id, title: a2.title, body: a2.body, category: a2.category, href: `/app/announcements/${a2.id}` },
  ]));
  return true;
}
