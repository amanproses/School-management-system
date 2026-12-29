import { z } from 'zod';
import { StudentAttendance } from '../../database/models/index.ts';
import { gridRoutes } from '../../shared/grid/export.ts';
import { createRouter, idParams } from '../../shared/http/router.ts';
import { dateSchema, optionalId, today } from '../../shared/person.ts';
import * as service from './attendance.service.ts';

export const attendanceRoutes = createRouter('/attendance');
const r = attendanceRoutes;
const view = { access: 'school', permission: 'attendance.view' } as const;
gridRoutes(r, '/', {
  name: 'attendance', title: 'Student attendance', model: StudentAttendance, defaultSort: 'date:desc,fullName:asc', include: [{ association: 'student' }, { association: 'section', include: [{ association: 'class' }] }],
  fields: {
    fullName: { label: 'Student', type: 'text', path: 'student.fullName', searchable: true }, admissionNumber: { label: 'Admission no.', type: 'text', path: 'student.admissionNumber', searchable: true }, date: { label: 'Date', type: 'date' }, status: { label: 'Status', type: 'enum' },
    className: { label: 'Class', type: 'text', path: 'section.class.name' }, sectionName: { label: 'Section', type: 'text', path: 'section.name' }, note: { label: 'Note', type: 'text' },
  },
  extra: (row) => ({ studentId: row.studentId }),
}, { ...view, scope: service.attendanceScope });
const date = dateSchema().default(today);
r.get('/sections', { ...view, query: z.object({ date }) }, ({ auth, query }) => service.sectionProgress(auth, query.date));
r.get('/day', { access: 'school', permission: 'attendance.mark', query: z.object({ date, sectionId: optionalId }) }, ({ auth, query }) => service.sectionDay(auth, query.sectionId ?? undefined, query.date));
r.put('/day', { access: 'school', permission: 'attendance.mark', body: service.markSchema }, ({ auth, body }) => service.markSection(auth, body));
r.get('/students/:id', { ...view, params: idParams }, ({ auth, params }) => service.studentSummary(auth, params.id));
r.get('/:id/corrections', { ...view, params: idParams }, ({ auth, params }) => service.corrections(auth, params.id));
r.post('/:id/corrections', { access: 'school', permission: 'attendance.correct', params: idParams, body: service.correctionSchema, status: 201 }, ({ auth, params, body }) => service.correct(auth, params.id, body));
