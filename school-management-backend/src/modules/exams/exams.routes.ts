import { Op, type WhereOptions } from 'sequelize';
import { z } from 'zod';
import { Examination, ExamType, GradeScale, MarkSheet, ReportCard } from '../../database/models/index.ts';
import { crudRoutes } from '../../shared/crud.ts';
import { unprocessable } from '../../shared/errors.ts';
import { gridRoutes } from '../../shared/grid/export.ts';
import { createRouter, idParams } from '../../shared/http/router.ts';
import { text } from '../../shared/person.ts';
import * as exams from './exams.service.ts';
import * as marks from './marks.service.ts';
import * as results from './results.service.ts';

export const examRoutes = createRouter('/exams');
const r = examRoutes;
const view = { access: 'school', permission: 'exam.view' } as const;
const edit = { access: 'school', permission: 'exam.create' } as const;
const byId = { params: idParams };
const name = z.string().trim().min(1, 'Enter a name').max(80);
crudRoutes(r, { path: '/types', entity: 'exam_type', view: 'exam.view', manage: 'exam.create', schema: z.object({ name, description: text(255), isActive: z.boolean().default(true) }), grid: { name: 'exam-types', title: 'Exam types', model: ExamType, defaultSort: 'name:asc', fields: { name: { label: 'Name', type: 'text', searchable: true }, description: { label: 'Description', type: 'text' }, isActive: { label: 'Active', type: 'boolean' } } } });
crudRoutes(r, {
  path: '/grade-scales', entity: 'grade_scale', view: 'exam.view', manage: 'exam.create', schema: z.object({ name, bands: exams.bandsSchema, isDefault: z.boolean().default(false) }),
  grid: { name: 'grade-scales', title: 'Grade scales', model: GradeScale, defaultSort: 'name:asc', fields: { name: { label: 'Name', type: 'text', searchable: true }, isDefault: { label: 'Default', type: 'boolean' } }, extra: (row) => ({ bands: row.bands }) },
  check: async ({ isDefault, bands }, current) => {
    if (bands && current && JSON.stringify(bands) !== JSON.stringify(current.bands) && (await Examination.count({ where: { gradeScaleId: current.id as string, status: 'published' } }))) throw unprocessable('Published results use these grades. Add a new grade scale instead.');
    if (isDefault) await GradeScale.update({ isDefault: false }, { where: { isDefault: true, ...(current ? { id: { [Op.ne]: current.id as string } } : {}) } as WhereOptions });
  },
});
gridRoutes(r, '/sheets', {
  name: 'mark-sheets', title: 'Mark sheets', model: MarkSheet, defaultSort: 'date:desc', include: [{ association: 'exam' }, { association: 'paper' }, { association: 'subject' }, { association: 'section', include: [{ association: 'class' }] }],
  fields: { examName: { label: 'Examination', type: 'text', path: 'exam.name', searchable: true }, subjectName: { label: 'Subject', type: 'text', path: 'subject.name', searchable: true }, className: { label: 'Class', type: 'text', path: 'section.class.name', searchable: true }, sectionName: { label: 'Section', type: 'text', path: 'section.name' }, date: { label: 'Date', type: 'date', path: 'paper.date' }, maxMarks: { label: 'Maximum', type: 'number', path: 'paper.maxMarks' }, status: { label: 'Status', type: 'enum' }, submittedAt: { label: 'Submitted', type: 'datetime' } },
  extra: (row) => ({ examinationId: row.examinationId }),
}, { ...view, scope: marks.sheetScope });
r.get('/sheets/:id', { ...view, ...byId }, ({ auth, params }) => marks.sheetDetail(auth, params.id));
r.put('/sheets/:id/marks', { access: 'school', permission: 'exam.marks.enter', ...byId, body: marks.marksSchema }, ({ auth, params, body }) => marks.saveMarks(auth, params.id, body));
r.post('/sheets/:id/review', { access: 'school', permission: 'exam.approve', ...byId, body: marks.reviewSchema }, ({ auth, params, body }) => marks.review(auth, params.id, body));
r.post('/marks/:id/correct', { access: 'school', permission: 'exam.correct', ...byId, body: results.correctionSchema }, ({ auth, params, body }) => results.correct(auth, params.id, body));
gridRoutes(r, '/report-cards', {
  name: 'report-cards', title: 'Report cards', model: ReportCard, defaultSort: 'examName:asc,fullName:asc', include: [{ association: 'exam' }, { association: 'student' }, { association: 'class' }, { association: 'section' }],
  fields: { fullName: { label: 'Student', type: 'text', path: 'student.fullName', searchable: true }, admissionNumber: { label: 'Admission number', type: 'text', path: 'student.admissionNumber', searchable: true }, examName: { label: 'Examination', type: 'text', path: 'exam.name', searchable: true }, className: { label: 'Class', type: 'text', path: 'class.name' }, sectionName: { label: 'Section', type: 'text', path: 'section.name' }, total: { label: 'Marks', type: 'number' }, maxTotal: { label: 'Maximum', type: 'number' }, percentage: { label: 'Percentage', type: 'number' }, grade: { label: 'Grade', type: 'text' }, result: { label: 'Result', type: 'enum' }, version: { label: 'Version', type: 'number' } },
  extra: (row) => ({ examinationId: row.examinationId, studentId: row.studentId }),
}, { ...view, scope: results.cardScope });
r.get('/report-cards/:id', { ...view, ...byId }, ({ auth, params }) => results.cardDetail(auth, params.id));
r.get('/report-cards/:id/pdf', { ...view, ...byId }, ({ auth, params, res }) => results.sendReportCard(auth, params.id, res));
r.get('/students/:id', { ...view, ...byId }, ({ auth, params }) => results.studentResults(auth, params.id));

gridRoutes(r, '/', {
  name: 'examinations', title: 'Examinations', model: Examination, defaultSort: 'startsOn:desc', include: [{ association: 'type' }, { association: 'session' }],
  fields: { name: { label: 'Name', type: 'text', searchable: true }, typeName: { label: 'Type', type: 'text', path: 'type.name' }, sessionName: { label: 'Session', type: 'text', path: 'session.name' }, startsOn: { label: 'First day', type: 'date' }, endsOn: { label: 'Last day', type: 'date' }, status: { label: 'Status', type: 'enum' }, publishedAt: { label: 'Published', type: 'datetime' } },
}, { ...view, scope: exams.examScope });
r.post('/', { ...edit, body: exams.createSchema, status: 201 }, ({ body }) => exams.create(body));
r.get('/:id', { ...view, ...byId }, ({ auth, params }) => exams.detail(auth, params.id));
r.patch('/:id', { ...edit, ...byId, body: exams.updateSchema }, ({ params, body, req }) => exams.update(params.id, body, req.body as object));
r.delete('/:id', { ...edit, ...byId }, ({ params }) => exams.remove(params.id));
r.put('/:id/papers', { ...edit, ...byId, body: exams.papersSchema }, ({ params, body }) => exams.setPapers(params.id, body));
r.post('/:id/open', { ...edit, ...byId }, ({ params }) => exams.open(params.id));
r.post('/:id/publish', { access: 'school', permission: 'exam.publish', ...byId }, ({ auth, params }) => results.publish(auth.userId, params.id));
