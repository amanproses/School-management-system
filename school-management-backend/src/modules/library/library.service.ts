import { Op, type WhereOptions } from 'sequelize';
import { z } from 'zod';
import { inTransaction } from '../../database/connection.ts';
import { Book, BookCategory, BookCopy, BookIssue, Employee, Student } from '../../database/models/index.ts';
import { audit } from '../../shared/audit.ts';
import type { AuthContext } from '../../shared/auth-context.ts';
import { conflict, found, unprocessable } from '../../shared/errors.ts';
import { amountOrZeroSchema } from '../../shared/money.ts';
import { Paged } from '../../shared/http/router.ts';
import { nextNumbers } from '../../shared/numbers.ts';
import { addDays, dateSchema, onlySent, optionalId, text, today } from '../../shared/person.ts';
import { ownedByStudentScope } from '../students/student-scope.ts';

export const copyStatusSchema = z.object({
  status: z.enum(['available', 'lost', 'damaged']),
  conditionNote: text(255),
});
export const addCopiesSchema = z.object({
  count: z.coerce.number().int().min(1).max(50).default(1),
  accessionPrefix: z.string().trim().min(1).max(16).default('ACC'),
  conditionNote: text(255),
});
export const issueSchema = z.object({
  copyId: z.uuid('Choose a copy'),
  borrowerType: z.enum(['student', 'employee']),
  borrowerId: z.uuid('Choose a borrower'),
  dueOn: dateSchema().refine((v) => v >= today(), 'Must not be before today').refine((v) => v <= addDays(today(), 366), 'Must be within one year'),
  note: text(255),
});
export const returnSchema = z.object({
  returnedOn: dateSchema().optional().refine((v) => !v || v <= today(), 'Must not be in the future'),
  lost: z.boolean().default(false),
  fineAmount: amountOrZeroSchema.default('0.00'),
  finePaid: z.boolean().default(false),
  note: text(255),
}).refine((v) => !v.finePaid || Number(v.fineAmount) > 0, { path: ['finePaid'], message: 'There is no fine to pay' });

export const bookSchema = z.object({
  categoryId: optionalId,
  title: z.string().trim().min(1, 'Enter a title').max(180),
  author: z.string().trim().min(1, 'Enter an author').max(160),
  isbn: text(32).refine((v) => v === null || /^[\dXx -]+$/.test(v) && [10, 13].includes(v.replace(/[ -]/g, '').length), 'Enter 10 or 13 digits'),
  publisher: text(120),
  edition: text(40),
  publicationYear: z.preprocess((v) => (v === '' ? null : v), z.coerce.number().int().min(1400).refine((v) => v <= new Date().getUTCFullYear() + 1, 'The year is in the future').nullish()).transform((v) => v ?? null),
  shelfLocation: text(60),
  isActive: z.boolean().default(true),
  copies: z.coerce.number().int().min(0).max(50).default(0),
});

export async function issueScope(auth: AuthContext): Promise<WhereOptions | undefined> {
  if (auth.can('library.issue') || auth.can('library.manage')) return undefined;
  if (auth.userType === 'student' || auth.userType === 'parent') return ownedByStudentScope(auth);
  const employee = await Employee.findOne({ where: { userId: auth.userId }, attributes: ['id'] });
  return employee ? { employeeId: employee.id } : { id: [] };
}

export async function recountCopies(bookId: string) {
  const [total, available] = await Promise.all([
    BookCopy.count({ where: { bookId, status: { [Op.ne]: 'lost' } } }),
    BookCopy.count({ where: { bookId, status: 'available' } }),
  ]);
  await Book.update({ totalCopies: total, availableCopies: available }, { where: { id: bookId } });
}

export async function addCopies(bookId: string, input: z.output<typeof addCopiesSchema>) {
  return inTransaction(async () => {
    const book = found(await Book.findByPk(bookId, { lock: true }), 'Book');
    const prefix = input.accessionPrefix.toUpperCase();
    // Copies that came from an import may already use numbers this counter has not reached.
    const numbers: string[] = [];
    while (numbers.length < input.count) {
      const next = await nextNumbers(`book_acc_${prefix}`, prefix, input.count - numbers.length);
      const taken = new Set((await BookCopy.findAll({ where: { accessionNumber: next }, attributes: ['accessionNumber'] })).map((c) => c.accessionNumber));
      numbers.push(...next.filter((n) => !taken.has(n)));
    }
    const created = await BookCopy.bulkCreate(numbers.map((accessionNumber) => ({
      bookId: book.id, accessionNumber, status: 'available' as const, conditionNote: input.conditionNote,
    })));
    await recountCopies(book.id);
    await audit({ action: 'book_copy.create', entityType: 'book', entityId: book.id, after: { count: created.length, accessionNumbers: numbers } });
    return created;
  });
}

export async function createBook(input: z.output<typeof bookSchema>) {
  return inTransaction(async () => {
    if (input.categoryId) found(await BookCategory.findByPk(input.categoryId), 'Category');
    const { copies, ...data } = input;
    const book = await Book.create({ ...data, totalCopies: 0, availableCopies: 0 });
    if (copies > 0) await addCopies(book.id, { count: copies, accessionPrefix: 'ACC', conditionNote: null });
    await audit({ action: 'book.create', entityType: 'book', entityId: book.id, after: book.get({ plain: true }) });
    return Book.findByPk(book.id, { include: [{ association: 'category' }] });
  });
}

/** Borrowers are shown by name only, and only to people who run the library. */
export const borrowers = [
  { association: 'student', attributes: ['id', 'fullName', 'admissionNumber'], paranoid: false },
  { association: 'employee', attributes: ['id', 'fullName', 'employeeCode'], paranoid: false },
];
export async function bookDetail(auth: AuthContext, id: string) {
  const book = found(await Book.findByPk(id, {
    include: [
      { association: 'category' },
      { association: 'copies' },
    ],
    order: [[{ model: BookCopy, as: 'copies' }, 'accessionNumber', 'ASC']],
  }), 'Book');
  const activeIssues = !auth.canAny(['library.issue', 'library.manage']) ? [] : await BookIssue.findAll({
    where: { bookId: id, status: 'issued' },
    include: [...borrowers, { association: 'copy' }],
    order: [['issuedOn', 'DESC']],
  });
  return { ...book.get({ plain: true }), activeIssues };
}

export const updateBook = (auth: AuthContext, id: string, input: Partial<z.output<typeof bookSchema>>, raw: unknown) =>
  inTransaction(async () => {
    const book = found(await Book.findByPk(id, { lock: true }), 'Book');
    const values = onlySent(input, raw);
    if (values.categoryId) found(await BookCategory.findByPk(values.categoryId), 'Category');
    const before = book.get({ plain: true });
    await book.update(values);
    await audit({ action: 'book.update', entityType: 'book', entityId: id, summary: book.title, before, after: book.get({ plain: true }) });
  }).then(() => bookDetail(auth, id));

export const deleteBook = (id: string) =>
  inTransaction(async () => {
    const book = found(await Book.findByPk(id, { lock: true }), 'Book');
    if (await BookIssue.count({ where: { bookId: id, status: 'issued' } })) throw unprocessable('Return all issued copies before deleting this book');
    await book.destroy();
    await audit({ action: 'book.delete', entityType: 'book', entityId: id, summary: book.title, before: book.get({ plain: true }) });
  });

export async function updateCopyStatus(copyId: string, input: z.output<typeof copyStatusSchema>) {
  return inTransaction(async () => {
    const copy = found(await BookCopy.findByPk(copyId, { lock: true }), 'Book copy');
    if (copy.status === 'issued') throw conflict('Return the issued copy before changing its status');
    const before = copy.get({ plain: true });
    await copy.update({ status: input.status, conditionNote: input.conditionNote });
    await recountCopies(copy.bookId);
    await audit({ action: 'book_copy.update', entityType: 'book_copy', entityId: copy.id, before, after: copy.get({ plain: true }) });
    return copy;
  });
}

export async function issueBook(auth: AuthContext, input: z.output<typeof issueSchema>) {
  return inTransaction(async () => {
    const copy = found(await BookCopy.findByPk(input.copyId, { lock: true }), 'Book copy');
    if (copy.status !== 'available') throw conflict('This copy is not available to issue');
    const issuedOn = today();
    if (input.dueOn < issuedOn) throw unprocessable('Due date cannot be before today');
    let studentId: string | null = null;
    let employeeId: string | null = null;
    if (input.borrowerType === 'student') {
      const student = found(await Student.findByPk(input.borrowerId), 'Student');
      if (student.status !== 'active') throw unprocessable('Books can only be issued to active students');
      studentId = student.id;
    } else {
      const employee = found(await Employee.findByPk(input.borrowerId), 'Employee');
      if (employee.status !== 'active') throw unprocessable('Books can only be issued to active staff');
      employeeId = employee.id;
    }
    const issue = await BookIssue.create({
      copyId: copy.id, bookId: copy.bookId, studentId, employeeId,
      issuedBy: auth.userId, issuedOn, dueOn: input.dueOn, status: 'issued', note: input.note,
    });
    await copy.update({ status: 'issued' });
    await recountCopies(copy.bookId);
    await audit({ action: 'book.issue', entityType: 'book_issue', entityId: issue.id, after: issue.get({ plain: true }) });
    return issue;
  });
}

export async function returnBook(auth: AuthContext, issueId: string, input: z.output<typeof returnSchema>) {
  return inTransaction(async () => {
    const issue = found(await BookIssue.findByPk(issueId, { lock: true }), 'Book issue');
    if (issue.status !== 'issued') throw conflict('This book is already closed');
    const returnedOn = input.returnedOn ?? today();
    if (returnedOn < issue.issuedOn) throw unprocessable('Return date cannot be before the issue date');
    const before = issue.get({ plain: true });
    await issue.update({
      returnedOn, returnedTo: auth.userId, status: input.lost ? 'lost' : 'returned',
      fineAmount: input.fineAmount, finePaid: input.finePaid, note: input.note ?? issue.note,
    });
    const copy = found(await BookCopy.findByPk(issue.copyId, { lock: true }), 'Book copy');
    await copy.update({ status: input.lost ? 'lost' : 'available' });
    await recountCopies(issue.bookId);
    await audit({ action: input.lost ? 'book.lost' : 'book.return', entityType: 'book_issue', entityId: issue.id, before, after: issue.get({ plain: true }) });
    return issue;
  });
}

export async function markFinePaid(issueId: string) {
  return inTransaction(async () => {
    const issue = found(await BookIssue.findByPk(issueId, { lock: true }), 'Book issue');
    if (Number(issue.fineAmount) <= 0) throw unprocessable('This issue has no fine');
    if (issue.finePaid) throw conflict('This fine is already paid');
    await issue.update({ finePaid: true });
    await audit({ action: 'book_fine.paid', entityType: 'book_issue', entityId: issue.id });
    return issue;
  });
}

/** People a book can be issued to, a page at a time, with only what is needed to recognise them. */
export async function borrowerPage(type: 'student' | 'employee', search: string, pageSize: number) {
  const like = { [Op.like]: `%${search.trim().replace(/[\\%_]/g, '\\$&')}%` };
  const where = (code: string) => ({ status: 'active', ...(search.trim() ? { [Op.or]: [{ fullName: like }, { [code]: like }] } : {}) }) as WhereOptions;
  const options = { limit: pageSize, order: [['fullName', 'ASC']] as [string, string][] };
  if (type === 'student') {
    const { rows, count } = await Student.findAndCountAll({ where: where('admissionNumber'), attributes: ['id', 'fullName', 'admissionNumber'], ...options });
    return new Paged(rows.map((r) => ({ id: r.id, name: r.fullName, code: r.admissionNumber })), { page: 1, pageSize, total: count });
  }
  const { rows, count } = await Employee.findAndCountAll({ where: where('employeeCode'), attributes: ['id', 'fullName', 'employeeCode'], ...options });
  return new Paged(rows.map((r) => ({ id: r.id, name: r.fullName, code: r.employeeCode })), { page: 1, pageSize, total: count });
}
