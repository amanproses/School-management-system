import { Decimal } from 'decimal.js';
import { Op, type WhereOptions } from 'sequelize';
import { z } from 'zod';
import { inTransaction } from '../../database/connection.ts';
import { Book, BookCategory, BookCopy, BookIssue, Employee, Student } from '../../database/models/index.ts';
import { audit } from '../../shared/audit.ts';
import type { AuthContext } from '../../shared/auth-context.ts';
import { conflict, found, unprocessable } from '../../shared/errors.ts';
import { amountSchema } from '../../shared/money.ts';
import { nextNumbers } from '../../shared/numbers.ts';
import { optionalId, text, today } from '../../shared/person.ts';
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
  dueOn: z.iso.date(),
  note: text(255),
});
export const returnSchema = z.object({
  returnedOn: z.iso.date().optional(),
  lost: z.boolean().default(false),
  fineAmount: amountSchema.optional(),
  finePaid: z.boolean().default(false),
  note: text(255),
});

export const bookSchema = z.object({
  categoryId: optionalId,
  title: z.string().trim().min(1, 'Enter a title').max(180),
  author: z.string().trim().min(1, 'Enter an author').max(160),
  isbn: text(32),
  publisher: text(120),
  edition: text(40),
  publicationYear: z.coerce.number().int().min(1400).max(2200).nullish().transform((v) => v ?? null),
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
    const numbers = await nextNumbers(`book_acc_${input.accessionPrefix.toUpperCase()}`, input.accessionPrefix.toUpperCase(), input.count);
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

export async function bookDetail(id: string) {
  const book = found(await Book.findByPk(id, {
    include: [
      { association: 'category' },
      { association: 'copies', order: [['accessionNumber', 'ASC']] },
    ],
  }), 'Book');
  const activeIssues = await BookIssue.findAll({
    where: { bookId: id, status: 'issued' },
    include: [{ association: 'student', paranoid: false }, { association: 'employee', paranoid: false }, { association: 'copy' }],
    order: [['issuedOn', 'DESC']],
  });
  return { ...book.get({ plain: true }), activeIssues };
}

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
    const fine = input.fineAmount ? new Decimal(input.fineAmount).toFixed(2) : '0.00';
    const before = issue.get({ plain: true });
    await issue.update({
      returnedOn, returnedTo: auth.userId, status: input.lost ? 'lost' : 'returned',
      fineAmount: fine, finePaid: input.finePaid, note: input.note ?? issue.note,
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
    await issue.update({ finePaid: true });
    await audit({ action: 'book_fine.paid', entityType: 'book_issue', entityId: issue.id });
    return issue;
  });
}

export async function listBorrowers(search = '') {
  const q = search.trim();
  const studentWhere: WhereOptions = { status: 'active', ...(q ? { [Op.or]: [{ fullName: { [Op.like]: `%${q}%` } }, { admissionNumber: { [Op.like]: `%${q}%` } }] } : {}) };
  const employeeWhere: WhereOptions = { status: 'active', ...(q ? { [Op.or]: [{ fullName: { [Op.like]: `%${q}%` } }, { employeeCode: { [Op.like]: `%${q}%` } }] } : {}) };
  const [students, employees] = await Promise.all([
    Student.findAll({ where: studentWhere, attributes: ['id', 'fullName', 'admissionNumber'], limit: 25, order: [['fullName', 'ASC']] }),
    Employee.findAll({ where: employeeWhere, attributes: ['id', 'fullName', 'employeeCode'], limit: 25, order: [['fullName', 'ASC']] }),
  ]);
  return { students, employees };
}
