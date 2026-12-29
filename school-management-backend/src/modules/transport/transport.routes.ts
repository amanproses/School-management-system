import { z } from 'zod';
import { Driver, StudentTransport, TransportRoute, TransportStop, Vehicle } from '../../database/models/index.ts';
import { crudRoutes } from '../../shared/crud.ts';
import { found } from '../../shared/errors.ts';
import { gridRoutes } from '../../shared/grid/export.ts';
import { createRouter, idParams } from '../../shared/http/router.ts';
import * as transport from './transport.service.ts';

export const transportRoutes = createRouter('/transport');
const r = transportRoutes;
const view = { access: 'school', permission: 'transport.view' } as const;
const manage = { access: 'school', permission: 'transport.manage' } as const;
const byId = { params: idParams };

crudRoutes(r, {
  path: '/vehicles', entity: 'vehicle', view: 'transport.manage', manage: 'transport.manage',
  schema: transport.vehicleSchema, check: transport.checkVehicle,
  grid: {
    name: 'vehicles', title: 'Vehicles', model: Vehicle, defaultSort: 'registrationNumber:asc',
    fields: {
      registrationNumber: { label: 'Registration no.', type: 'text', searchable: true },
      model: { label: 'Model', type: 'text', searchable: true },
      capacity: { label: 'Seats', type: 'number' },
      status: { label: 'Status', type: 'enum' },
      insuranceExpiresOn: { label: 'Insurance expiry', type: 'date' },
      fitnessExpiresOn: { label: 'Fitness expiry', type: 'date' },
    },
  },
});

crudRoutes(r, {
  path: '/drivers', entity: 'driver', view: 'transport.manage', manage: 'transport.manage',
  schema: transport.driverSchema,
  grid: {
    name: 'drivers', title: 'Drivers', model: Driver, defaultSort: 'name:asc',
    fields: {
      name: { label: 'Name', type: 'text', searchable: true },
      phone: { label: 'Phone', type: 'text', searchable: true },
      licenseNumber: { label: 'License no.', type: 'text', searchable: true },
      licenseExpiresOn: { label: 'License expiry', type: 'date' },
      status: { label: 'Status', type: 'enum' },
    },
  },
});

crudRoutes(r, {
  path: '/routes', entity: 'transport_route', view: 'transport.view', manage: 'transport.manage',
  schema: transport.routeSchema,
  grid: {
    name: 'transport-routes', title: 'Transport routes', model: TransportRoute, defaultSort: 'name:asc',
    include: [{ association: 'vehicle' }, { association: 'driver' }],
    fields: {
      name: { label: 'Route', type: 'text', searchable: true },
      vehicleNumber: { label: 'Vehicle', type: 'text', path: 'vehicle.registrationNumber' },
      driverName: { label: 'Driver', type: 'text', path: 'driver.name' },
      monthlyFee: { label: 'Monthly fee', type: 'money' },
      isActive: { label: 'Active', type: 'boolean' },
    },
    extra: (row) => ({ vehicleId: row.vehicleId, driverId: row.driverId, morningStart: row.morningStart, afternoonStart: row.afternoonStart }),
  },
  check: transport.checkRoute,
});
// Lists every rider, so it is for people who run transport.
r.get('/routes/:id/detail', { ...manage, ...byId }, ({ params }) => transport.routeDetail(params.id));

r.get('/routes/:id/stops', { ...view, ...byId }, async ({ params }) => {
  found(await TransportRoute.findByPk(params.id), 'Route');
  return TransportStop.findAll({ where: { routeId: params.id }, order: [['sortOrder', 'ASC'], ['name', 'ASC']] });
});

crudRoutes(r, {
  path: '/stops', entity: 'transport_stop', view: 'transport.view', manage: 'transport.manage',
  schema: transport.stopSchema,
  grid: {
    name: 'transport-stops', title: 'Transport stops', model: TransportStop, defaultSort: 'sortOrder:asc',
    include: [{ association: 'route' }],
    fields: {
      name: { label: 'Stop', type: 'text', searchable: true },
      routeName: { label: 'Route', type: 'text', path: 'route.name' },
      sortOrder: { label: 'Order', type: 'number' },
      monthlyFee: { label: 'Monthly fee', type: 'money' },
    },
    extra: (row) => ({ routeId: row.routeId, pickupTime: row.pickupTime, dropTime: row.dropTime }),
  },
  check: transport.checkStop,
});

r.get('/students', { ...manage, query: z.object({ search: z.string().max(100).default(''), pageSize: z.coerce.number().int().min(1).max(100).default(20) }) }, ({ query }) => transport.studentPage(query.search, query.pageSize));
r.get('/students/:id', { ...view, ...byId }, ({ auth, params }) => transport.studentTransportInfo(auth, params.id));

gridRoutes(r, '/assignments', {
  name: 'student-transport', title: 'Transport assignments', model: StudentTransport, defaultSort: 'fullName:asc',
  include: [{ association: 'student', paranoid: false }, { association: 'session' }, { association: 'route' }, { association: 'stop' }],
  fields: {
    fullName: { label: 'Student', type: 'text', path: 'student.fullName', searchable: true },
    admissionNumber: { label: 'Admission no.', type: 'text', path: 'student.admissionNumber', searchable: true },
    sessionName: { label: 'Session', type: 'text', path: 'session.name' },
    routeName: { label: 'Route', type: 'text', path: 'route.name', searchable: true },
    stopName: { label: 'Stop', type: 'text', path: 'stop.name', searchable: true },
    startsOn: { label: 'From', type: 'date' },
    status: { label: 'Status', type: 'enum' },
  },
  extra: (row) => ({ studentId: row.studentId, sessionId: row.sessionId, routeId: row.routeId, stopId: row.stopId, endsOn: row.endsOn }),
}, { ...view, scope: transport.assignmentScope });

r.post('/assignments', { ...manage, body: transport.assignmentSchema, status: 201 }, ({ body }) => transport.assignStudent(body));
r.delete('/assignments/:id', { ...manage, ...byId }, ({ params }) => transport.removeAssignment(params.id));
