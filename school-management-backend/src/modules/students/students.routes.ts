import { z } from 'zod';
import { Student } from '../../database/models/index.ts';
import { gridRoutes } from '../../shared/grid/export.ts';
import { createRouter, idParams } from '../../shared/http/router.ts';
import { emailSchema } from '../auth/auth.validator.ts';
import { openPortalAccount } from '../parents/parents.service.ts';
import { studentScope } from './student-scope.ts';
import * as service from './students.service.ts';

export const studentRoutes = createRouter('/students');
const r = studentRoutes;
const allow = <const P extends import('../../shared/rbac/catalogue.ts').Permission>(permission: P) => ({ access: 'school', permission }) as const;

gridRoutes(r, '/', {
  name: 'students', title: 'Students', model: Student, defaultSort: 'fullName:asc',
  include: [{ association: 'currentEnrollment', include: [{ association: 'class', attributes: ['name', 'sortOrder'] }, { association: 'section', attributes: ['name'] }, { association: 'session', attributes: ['name'] }] }],
  fields: {
    fullName: { label: 'Name', type: 'text', searchable: true }, admissionNumber: { label: 'Admission no.', type: 'text', searchable: true }, className: { label: 'Class', type: 'text', path: 'currentEnrollment.class.name' }, sectionName: { label: 'Section', type: 'text', path: 'currentEnrollment.section.name' },
    rollNumber: { label: 'Roll no.', type: 'text', path: 'currentEnrollment.rollNumber' }, sessionName: { label: 'Session', type: 'text', path: 'currentEnrollment.session.name' }, status: { label: 'Status', type: 'enum' }, gender: { label: 'Gender', type: 'enum' }, dateOfBirth: { label: 'Date of birth', type: 'date' },
    phone: { label: 'Phone', type: 'text', searchable: true }, email: { label: 'Email', type: 'text', searchable: true }, city: { label: 'City', type: 'text' }, admittedOn: { label: 'Admitted', type: 'date' }, classOrder: { label: 'Class order', type: 'number', path: 'currentEnrollment.class.sortOrder' },
  },
  extra: (row) => { const e = row.currentEnrollment as { classId: string; sectionId: string; sessionId: string } | null; return { photoFileId: row.photoFileId, classId: e?.classId ?? null, sectionId: e?.sectionId ?? null, sessionId: e?.sessionId ?? null }; },
}, { ...allow('student.view'), scope: studentScope });
r.post('/', { ...allow('student.create'), body: service.createStudentSchema, status: 201 }, ({ auth, body }) => service.createStudent(auth, body));
r.post('/promotion', { ...allow('student.promote'), body: service.promotionSchema }, ({ auth, body }) => service.promote(auth, body));
r.delete('/documents/:id', { ...allow('student.documents'), params: idParams }, ({ auth, params }) => service.removeDocument(auth, params.id));
r.get('/:id', { ...allow('student.view'), params: idParams }, ({ auth, params }) => service.getStudent(auth, params.id));
r.patch('/:id', { ...allow('student.update'), params: idParams, body: service.updateStudentSchema }, ({ auth, params, body, req }) => service.updateStudent(auth, params.id, body, req.body));
r.delete('/:id', { ...allow('student.delete'), params: idParams }, ({ auth, params }) => service.archive(auth, params.id));
r.put('/:id/section', { ...allow('student.update'), params: idParams, body: service.placementSchema }, ({ auth, params, body }) => service.moveStudent(auth, params.id, body));
r.post('/:id/leave', { ...allow('student.promote'), params: idParams, body: service.leaveSchema }, ({ auth, params, body }) => service.leave(auth, params.id, body));
r.post('/:id/documents', { ...allow('student.documents'), params: idParams, body: service.documentSchema, status: 201 }, ({ auth, params, body }) => service.addDocument(auth, { studentId: params.id }, body));
r.post('/:id/account', { ...allow('student.update'), params: idParams, body: z.object({ email: emailSchema }), status: 201 }, ({ params, body }) => openPortalAccount('student', params.id, body.email));
r.get('/:id/activity', { ...allow('audit.view'), params: idParams }, ({ auth, params }) => service.activity(auth, params.id));
