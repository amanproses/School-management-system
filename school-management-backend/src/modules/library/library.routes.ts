import { Op } from 'sequelize';
import { z } from 'zod';
import { Book, BookCategory, BookCopy, BookIssue } from '../../database/models/index.ts';
import { crudRoutes } from '../../shared/crud.ts';
import { found } from '../../shared/errors.ts';
import { gridRoutes } from '../../shared/grid/export.ts';
import { createRouter, idParams } from '../../shared/http/router.ts';
import { text } from '../../shared/person.ts';
import * as library from './library.service.ts';

export const libraryRoutes = createRouter('/library');
const r = libraryRoutes;
const view = { access: 'school', permission: 'library.view' } as const;
const manage = { access: 'school', permission: 'library.manage' } as const;
const issue = { access: 'school', permission: 'library.issue' } as const;
const byId = { params: idParams };

crudRoutes(r, {
  path: '/categories', entity: 'book_category', view: 'library.view', manage: 'library.manage',
  schema: z.object({ name: z.string().trim().min(1, 'Enter a name').max(80), description: text(255) }),
  grid: {
    name: 'book-categories', title: 'Book categories', model: BookCategory, defaultSort: 'name:asc',
    fields: { name: { label: 'Name', type: 'text', searchable: true }, description: { label: 'Description', type: 'text' } },
  },
});

gridRoutes(r, '/books', {
  name: 'books', title: 'Library books', model: Book, defaultSort: 'title:asc', include: [{ association: 'category' }],
  fields: {
    title: { label: 'Title', type: 'text', searchable: true },
    author: { label: 'Author', type: 'text', searchable: true },
    isbn: { label: 'ISBN', type: 'text', searchable: true },
    categoryName: { label: 'Category', type: 'text', path: 'category.name' },
    shelfLocation: { label: 'Shelf', type: 'text' },
    totalCopies: { label: 'Total', type: 'number' },
    availableCopies: { label: 'Available', type: 'number' },
    isActive: { label: 'Active', type: 'boolean' },
  },
  extra: (row) => ({ categoryId: row.categoryId, publisher: row.publisher, edition: row.edition, publicationYear: row.publicationYear }),
}, view);

r.post('/books', { ...manage, body: library.bookSchema, status: 201 }, ({ body }) => library.createBook(body));
r.get('/books/:id', { ...view, ...byId }, ({ auth, params }) => library.bookDetail(auth, params.id));
r.patch('/books/:id', { ...manage, ...byId, body: library.bookSchema.omit({ copies: true }).partial() }, ({ auth, params, body, req }) => library.updateBook(auth, params.id, body, req.body));
r.delete('/books/:id', { ...manage, ...byId }, ({ params }) => library.deleteBook(params.id));
r.post('/books/:id/copies', { ...manage, ...byId, body: library.addCopiesSchema, status: 201 }, ({ params, body }) => library.addCopies(params.id, body));

gridRoutes(r, '/copies', {
  name: 'book-copies', title: 'Book copies', model: BookCopy, defaultSort: 'accessionNumber:asc', include: [{ association: 'book' }],
  fields: {
    accessionNumber: { label: 'Accession no.', type: 'text', searchable: true },
    title: { label: 'Book', type: 'text', path: 'book.title', searchable: true },
    author: { label: 'Author', type: 'text', path: 'book.author' },
    status: { label: 'Status', type: 'enum' },
    conditionNote: { label: 'Condition', type: 'text' },
  },
  extra: (row) => ({ bookId: row.bookId }),
}, view);
r.patch('/copies/:id', { ...manage, ...byId, body: library.copyStatusSchema }, ({ params, body }) => library.updateCopyStatus(params.id, body));

r.get('/borrowers', { ...issue, query: z.object({ type: z.enum(['student', 'employee']).default('student'), search: z.string().max(100).default(''), pageSize: z.coerce.number().int().min(1).max(100).default(20) }) }, ({ query }) => library.borrowerPage(query.type, query.search, query.pageSize));

gridRoutes(r, '/issues', {
  name: 'book-issues', title: 'Book issues', model: BookIssue, defaultSort: 'issuedOn:desc',
  include: [{ association: 'book', paranoid: false }, { association: 'copy' }, ...library.borrowers],
  fields: {
    accessionNumber: { label: 'Accession no.', type: 'text', path: 'copy.accessionNumber', searchable: true },
    title: { label: 'Book', type: 'text', path: 'book.title', searchable: true },
    studentName: { label: 'Student', type: 'text', path: 'student.fullName', searchable: true },
    employeeName: { label: 'Staff', type: 'text', path: 'employee.fullName', searchable: true },
    issuedOn: { label: 'Issued', type: 'date' },
    dueOn: { label: 'Due', type: 'date' },
    returnedOn: { label: 'Returned', type: 'date' },
    fineAmount: { label: 'Fine', type: 'money' },
    finePaid: { label: 'Fine paid', type: 'boolean' },
    status: { label: 'Status', type: 'enum' },
  },
  extra: (row) => ({ bookId: row.bookId, copyId: row.copyId, studentId: row.studentId, employeeId: row.employeeId, note: row.note }),
}, { ...view, scope: library.issueScope });

r.get('/issues/:id', { ...view, ...byId }, async ({ auth, params }) => {
  const scope = await library.issueScope(auth);
  return found(await BookIssue.findOne({
    where: { [Op.and]: [{ id: params.id }, ...(scope ? [scope] : [])] },
    include: [{ association: 'book', paranoid: false }, { association: 'copy' }, ...library.borrowers],
  }), 'Book issue');
});
r.post('/issues', { ...issue, body: library.issueSchema, status: 201 }, ({ auth, body }) => library.issueBook(auth, body));
r.post('/issues/:id/return', { ...issue, ...byId, body: library.returnSchema }, ({ auth, params, body }) => library.returnBook(auth, params.id, body));
r.post('/issues/:id/pay-fine', { ...issue, ...byId }, ({ params }) => library.markFinePaid(params.id));
