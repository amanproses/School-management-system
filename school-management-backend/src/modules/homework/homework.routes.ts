import { Homework } from '../../database/models/index.ts';
import { gridRoutes } from '../../shared/grid/export.ts';
import { createRouter, idParams } from '../../shared/http/router.ts';
import * as service from './homework.service.ts';

export const homeworkRoutes = createRouter('/homework');
const r = homeworkRoutes;
const view = { access: 'school', permission: 'homework.view' } as const;
const edit = { access: 'school', permission: 'homework.create' } as const;
gridRoutes(r, '/', {
  name: 'homework', title: 'Homework', model: Homework, defaultSort: 'dueOn:desc', include: [{ association: 'section', include: [{ association: 'class' }] }, { association: 'subject' }, { association: 'creator' }],
  fields: {
    title: { label: 'Title', type: 'text', searchable: true }, subjectName: { label: 'Subject', type: 'text', path: 'subject.name', searchable: true }, className: { label: 'Class', type: 'text', path: 'section.class.name' }, sectionName: { label: 'Section', type: 'text', path: 'section.name' },
    assignedOn: { label: 'Given on', type: 'date' }, dueOn: { label: 'Due', type: 'date' }, teacherName: { label: 'Given by', type: 'text', path: 'creator.name' }, maxMarks: { label: 'Marks', type: 'number' },
  },
}, { ...view, scope: service.homeworkScope });
r.get('/targets', edit, ({ auth }) => service.targets(auth));
r.post('/', { ...edit, body: service.createSchema, status: 201 }, ({ auth, body }) => service.create(auth, body));
r.post('/submissions/:id/review', { access: 'school', permission: 'homework.grade', params: idParams, body: service.reviewSchema }, ({ auth, params, body }) => service.review(auth, params.id, body));
r.get('/:id', { ...view, params: idParams }, ({ auth, params }) => service.detail(auth, params.id));
r.patch('/:id', { ...edit, params: idParams, body: service.updateSchema }, ({ auth, params, body, req }) => service.update(auth, params.id, body, req.body as object));
r.delete('/:id', { ...edit, params: idParams }, ({ auth, params }) => service.remove(auth, params.id));
r.put('/:id/submission', { access: 'school', permission: 'homework.submit', params: idParams, body: service.submitSchema }, ({ auth, params, body }) => service.submit(auth, params.id, body));
