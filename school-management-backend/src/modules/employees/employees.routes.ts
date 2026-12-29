import { z } from 'zod';
import { Employee, EmployeeAttendance, TeacherAssignment } from '../../database/models/index.ts';
import { gridRoutes } from '../../shared/grid/export.ts';
import { createRouter, idParams } from '../../shared/http/router.ts';
import { dateSchema, today } from '../../shared/person.ts';
import { documentSchema } from '../students/students.service.ts';
import * as service from './employees.service.ts';

export const employeeRoutes = createRouter('/employees');
const r = employeeRoutes;
const view = { access: 'school', permission: ['employee.view', 'teacher.view'] } as const;
const update = { access: 'school', permission: 'employee.update' } as const;

gridRoutes(r, '/', {
  name: 'employees', title: 'Staff', model: Employee, defaultSort: 'fullName:asc', include: [{ association: 'department', attributes: ['name'] }, { association: 'designation', attributes: ['name'] }, { association: 'user', attributes: ['status'] }],
  fields: {
    fullName: { label: 'Name', type: 'text', searchable: true }, employeeCode: { label: 'Staff code', type: 'text', searchable: true }, isTeacher: { label: 'Teacher', type: 'boolean' }, departmentName: { label: 'Department', type: 'text', path: 'department.name' }, designationName: { label: 'Designation', type: 'text', path: 'designation.name' },
    phone: { label: 'Phone', type: 'text', searchable: true }, email: { label: 'Email', type: 'text', searchable: true }, status: { label: 'Status', type: 'enum' }, joinedOn: { label: 'Joined', type: 'date' }, accountStatus: { label: 'Account', type: 'enum', path: 'user.status' }, salary: { label: 'Salary', type: 'money', permission: 'employee.salary.view' },
  },
  extra: (row) => ({ photoFileId: row.photoFileId }),
}, { ...view, scope: service.employeeScope });
r.get('/me', { access: 'school-member', reason: 'Returns only the staff record of the signed-in user' }, ({ auth }) => service.getOwn(auth));
r.post('/', { access: 'school', permission: ['employee.create', 'teacher.create'], body: service.createEmployeeSchema, status: 201 }, ({ auth, body, req }) => service.createEmployee(auth, body, req.body as object));

gridRoutes(r, '/assignments', {
  name: 'assignments', title: 'Teaching assignments', model: TeacherAssignment, defaultSort: 'classOrder:asc,sectionName:asc',
  include: [{ association: 'session' }, { association: 'section', include: [{ association: 'class' }] }, { association: 'subject' }, { association: 'employee' }],
  fields: {
    className: { label: 'Class', type: 'text', path: 'section.class.name', searchable: true }, sectionName: { label: 'Section', type: 'text', path: 'section.name' }, subjectName: { label: 'Subject', type: 'text', path: 'subject.name', searchable: true }, teacherName: { label: 'Teacher', type: 'text', path: 'employee.fullName', searchable: true },
    sessionName: { label: 'Session', type: 'text', path: 'session.name' }, classOrder: { label: 'Class order', type: 'number', path: 'section.class.sortOrder' },
  },
  extra: (row) => ({ employeeId: row.employeeId }),
}, { access: 'school', permission: 'teacher.view' });
const assign = { access: 'school', permission: 'teacher.assign' } as const;
r.post('/assignments', { ...assign, body: service.assignmentSchema, status: 201 }, ({ body }) => service.assign(body));
r.patch('/assignments/:id', { ...assign, params: idParams, body: z.object({ employeeId: z.uuid('Choose a teacher') }) }, ({ params, body }) => service.reassign(params.id, body.employeeId));
r.delete('/assignments/:id', { ...assign, params: idParams }, ({ params }) => service.unassign(params.id));

gridRoutes(r, '/attendance', {
  name: 'employee-attendance', title: 'Staff attendance', model: EmployeeAttendance, defaultSort: 'date:desc,fullName:asc', include: [{ association: 'employee' }],
  fields: {
    fullName: { label: 'Name', type: 'text', path: 'employee.fullName', searchable: true }, employeeCode: { label: 'Staff code', type: 'text', path: 'employee.employeeCode', searchable: true }, date: { label: 'Date', type: 'date' }, status: { label: 'Status', type: 'enum' },
    checkIn: { label: 'In', type: 'text' }, checkOut: { label: 'Out', type: 'text' }, note: { label: 'Note', type: 'text' },
  },
}, { access: 'school', permission: 'employee_attendance.view' });
r.get('/attendance/day', { access: 'school', permission: ['employee_attendance.view', 'employee_attendance.mark'], query: z.object({ date: dateSchema().default(today) }) }, ({ query }) => service.staffDay(query.date));
r.put('/attendance/day', { access: 'school', permission: 'employee_attendance.mark', body: service.staffAttendanceSchema }, ({ auth, body }) => service.markStaff(auth, body));

r.delete('/documents/:id', { ...update, params: idParams }, ({ params }) => service.removeDocument(params.id));
r.get('/:id', { ...view, params: idParams }, ({ auth, params }) => service.getEmployee(auth, params.id));
r.patch('/:id', { ...update, params: idParams, body: service.updateEmployeeSchema }, ({ auth, params, body, req }) => service.updateEmployee(auth, params.id, body, req.body as object));
r.delete('/:id', { access: 'school', permission: 'employee.delete', params: idParams }, ({ auth, params }) => service.archive(auth, params.id));
r.post('/:id/left', { ...update, params: idParams, body: service.leftSchema }, ({ auth, params, body }) => service.markLeft(auth, params.id, body.leftOn));
r.post('/:id/account', { access: 'school', permission: 'user.manage', params: idParams, body: service.accountSchema, status: 201 }, ({ auth, params, body }) => service.giveAccount(auth, params.id, body));
r.post('/:id/documents', { ...update, params: idParams, body: documentSchema, status: 201 }, ({ auth, params, body }) => service.addDocument(auth, params.id, body));
