import { z } from 'zod';
import { inTransaction } from '../../database/connection.ts';
import { AcademicSession, SchoolClass, Section, StudentAdmission, StudentDocument } from '../../database/models/index.ts';
import { audit } from '../../shared/audit.ts';
import { forbidden, found, unprocessable } from '../../shared/errors.ts';
import { gridRoutes } from '../../shared/grid/export.ts';
import { createRouter, idParams } from '../../shared/http/router.ts';
import { nextNumber } from '../../shared/numbers.ts';
import { addressFields, fullName, onlySent, optionalEmail, personFields, text, today } from '../../shared/person.ts';
import { relationSchema } from '../parents/parents.service.ts';
import { addDocument, createStudent, documentSchema } from '../students/students.service.ts';
import { phoneSchema } from '../users/users.validator.ts';

type Status = InstanceType<typeof StudentAdmission>['status'];
/** Enrolled is reached only through the enrol endpoint. */
const next: Record<Status, Status[]> = {
  enquiry: ['applied', 'withdrawn'], applied: ['under_review', 'withdrawn'], under_review: ['approved', 'rejected', 'withdrawn'], approved: ['withdrawn'], rejected: ['under_review'], withdrawn: [], enrolled: [],
};
const schema = z.object({
  ...personFields, ...addressFields, sessionId: z.uuid('Choose a session'), classId: z.uuid('Choose a class'), previousSchool: text(200), guardianName: z.string().trim().min(2, 'Enter the full name').max(150),
  guardianRelation: relationSchema, guardianPhone: phoneSchema, guardianEmail: optionalEmail, notes: text(1000),
});
export const admissionRoutes = createRouter('/admissions');
const r = admissionRoutes;
const get = async (id: string, lock = false) => found(await StudentAdmission.findByPk(id, lock ? { lock: true } : {}), 'Application');
async function check(values: { sessionId?: string; classId?: string }) {
  if (values.sessionId && found(await AcademicSession.findByPk(values.sessionId), 'Academic session').status === 'closed') throw unprocessable('This session is closed');
  if (values.classId) found(await SchoolClass.findByPk(values.classId), 'Class');
}

gridRoutes(r, '/', {
  name: 'admissions', title: 'Admissions', model: StudentAdmission, defaultSort: 'createdAt:desc', include: [{ association: 'session', attributes: ['name'] }, { association: 'class', attributes: ['name'] }],
  fields: {
    fullName: { label: 'Applicant', type: 'text', searchable: true }, applicationNumber: { label: 'Application no.', type: 'text', searchable: true }, status: { label: 'Status', type: 'enum' }, className: { label: 'Class', type: 'text', path: 'class.name' }, sessionName: { label: 'Session', type: 'text', path: 'session.name' },
    guardianName: { label: 'Guardian', type: 'text', searchable: true }, guardianPhone: { label: 'Guardian phone', type: 'text', searchable: true }, guardianEmail: { label: 'Guardian email', type: 'text' }, createdAt: { label: 'Received', type: 'datetime' },
  },
}, { access: 'school', permission: 'admission.view' });
r.get('/:id', { access: 'school', permission: 'admission.view', params: idParams }, async ({ params }) => {
  const row = await get(params.id);
  const [documents, schoolClass, session] = await Promise.all([
    StudentDocument.findAll({ where: { admissionId: row.id }, include: [{ association: 'file', attributes: ['originalName', 'mimeType', 'size'] }] }), SchoolClass.findByPk(row.classId), AcademicSession.findByPk(row.sessionId),
  ]);
  return { ...row.get({ plain: true }), documents, className: schoolClass?.name, sessionName: session?.name, nextStatuses: next[row.status] };
});
r.post('/', { access: 'school', permission: 'admission.create', body: schema.extend({ status: z.enum(['enquiry', 'applied']).default('enquiry') }), status: 201 }, ({ body }) => inTransaction(async () => {
  await check(body);
  const applicationNumber = await nextNumber('application', 'APP', async (n) => Boolean(await StudentAdmission.findOne({ where: { applicationNumber: n } })));
  const row = await StudentAdmission.create({ ...body, fullName: fullName(body), applicationNumber });
  await audit({ action: 'admission.create', entityType: 'admission', entityId: row.id, summary: row.fullName, after: row.get({ plain: true }) });
  return row;
}));
r.patch('/:id', { access: 'school', permission: 'admission.update', params: idParams, body: schema.partial() }, ({ params, body, req }) => inTransaction(async () => {
  const row = await get(params.id, true);
  if (['enrolled', 'withdrawn', 'rejected'].includes(row.status)) throw unprocessable('This application is closed');
  await check(body);
  const before = row.get({ plain: true });
  const changes = onlySent(body, req.body);
  await row.update({ ...changes, fullName: fullName({ ...before, ...changes }) });
  await audit({ action: 'admission.update', entityType: 'admission', entityId: row.id, summary: row.fullName, before, after: row.get({ plain: true }) });
  return row;
}));
r.post('/:id/status', { access: 'school', permission: ['admission.update', 'admission.approve'], params: idParams, body: z.object({ status: z.enum(['applied', 'under_review', 'approved', 'rejected', 'withdrawn']), note: text(500) }).refine((v) => v.status !== 'rejected' || v.note, { path: ['note'], message: 'Give a reason' }) }, ({ auth, params, body }) =>
  inTransaction(async () => {
    const row = await get(params.id, true);
    const decision = body.status === 'approved' || body.status === 'rejected' || row.status === 'rejected' || row.status === 'approved';
    if (!auth.can(decision ? 'admission.approve' : 'admission.update')) throw forbidden(decision ? 'Only an approver can decide on an application' : undefined);
    if (!next[row.status].includes(body.status)) throw unprocessable(`An application that is ${row.status.replace('_', ' ')} cannot become ${body.status.replace('_', ' ')}`);
    const before = row.status;
    await row.update({ status: body.status, ...(body.note ? { reviewNote: body.note } : {}), ...(decision ? { reviewedBy: auth.userId, reviewedAt: new Date() } : {}) });
    await audit({ action: 'admission.status', entityType: 'admission', entityId: row.id, summary: row.fullName, before: { status: before }, after: { status: body.status, note: body.note } });
    return { status: row.status, nextStatuses: next[row.status] };
  }));
/** Turns an approved application into a student with a class, a parent and the documents already collected. */
r.post('/:id/enrol', { access: 'school', permission: 'admission.approve', params: idParams, body: z.object({ sectionId: z.uuid('Choose a section'), rollNumber: text(20), admissionNumber: z.string().trim().max(30).regex(/^[\w/-]*$/, 'Use letters, numbers, / and -').optional(), parentId: z.uuid().nullish() }), status: 201 }, ({ auth, params, body }) =>
  inTransaction(async () => {
    const row = await get(params.id, true);
    if (row.status !== 'approved') throw unprocessable('Approve the application first');
    const section = found(await Section.findByPk(body.sectionId), 'Section');
    if (section.classId !== row.classId) throw unprocessable('Choose a section of the class the applicant applied for');
    const { firstName, lastName, gender, dateOfBirth, addressLine, city, state, postalCode, previousSchool, sessionId } = row;
    const address = { addressLine, city, state, postalCode };
    const student = await createStudent(auth, {
      firstName, lastName, gender, dateOfBirth, ...address, previousSchool, sessionId, sectionId: body.sectionId, rollNumber: body.rollNumber, admissionNumber: body.admissionNumber || undefined, admittedOn: today(), bloodGroup: null, nationality: null, email: null, phone: null, photoFileId: null, medicalNotes: null,
      guardian: { relation: row.guardianRelation, isPrimary: true, ...(body.parentId ? { parentId: body.parentId } : { parent: { name: row.guardianName, phone: row.guardianPhone, email: row.guardianEmail, occupation: null, ...address } }) },
    });
    await StudentDocument.update({ studentId: student.id }, { where: { admissionId: row.id } });
    await row.update({ status: 'enrolled', studentId: student.id });
    await audit({ action: 'admission.enrol', entityType: 'admission', entityId: row.id, summary: row.fullName, after: { student: student.admissionNumber } });
    return student;
  }));
r.post('/:id/documents', { access: 'school', permission: ['admission.create', 'admission.update'], params: idParams, body: documentSchema, status: 201 }, async ({ auth, params, body }) => {
  if ((await get(params.id)).studentId) throw unprocessable('Add documents to the student profile instead');
  return addDocument(auth, { admissionId: params.id }, body);
});
