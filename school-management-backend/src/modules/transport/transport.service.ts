import { Op, type WhereOptions } from 'sequelize';
import { z } from 'zod';
import { inTransaction } from '../../database/connection.ts';
import { AcademicSession, Driver, Student, StudentTransport, TransportRoute, TransportStop, Vehicle } from '../../database/models/index.ts';
import { audit } from '../../shared/audit.ts';
import type { AuthContext } from '../../shared/auth-context.ts';
import { found, unprocessable } from '../../shared/errors.ts';
import { Paged } from '../../shared/http/router.ts';
import { amountOrZeroSchema } from '../../shared/money.ts';
import { dateSchema, optionalDate, optionalId, optionalTime, text, today } from '../../shared/person.ts';
import { findStudent, ownedByStudentScope } from '../students/student-scope.ts';
import { phoneSchema } from '../users/users.validator.ts';

export const vehicleSchema = z.object({
  registrationNumber: z.string().trim().min(1, 'Enter a registration number').max(40),
  model: text(100),
  capacity: z.coerce.number().int().min(1).max(200),
  status: z.enum(['active', 'maintenance', 'inactive']).default('active'),
  insuranceExpiresOn: optionalDate,
  fitnessExpiresOn: optionalDate,
  notes: text(255),
});
export const driverSchema = z.object({
  name: z.string().trim().min(1, 'Enter a name').max(120),
  phone: phoneSchema,
  licenseNumber: z.string().trim().min(1, 'Enter a license number').max(60),
  licenseExpiresOn: optionalDate,
  address: text(255),
  status: z.enum(['active', 'inactive']).default('active'),
});
export const routeSchema = z.object({
  name: z.string().trim().min(1, 'Enter a name').max(120),
  vehicleId: optionalId,
  driverId: optionalId,
  monthlyFee: amountOrZeroSchema.default('0.00'),
  morningStart: optionalTime,
  afternoonStart: optionalTime,
  isActive: z.boolean().default(true),
});
export const stopSchema = z.object({
  routeId: z.uuid('Choose a route'),
  name: z.string().trim().min(1, 'Enter a stop name').max(120),
  pickupTime: optionalTime,
  dropTime: optionalTime,
  sortOrder: z.coerce.number().int().min(0).max(1000).default(0),
  monthlyFee: z.preprocess((v) => (v === '' ? null : v), amountOrZeroSchema.nullish()).transform((v) => v ?? null),
});
export const assignmentSchema = z.object({
  studentId: z.uuid('Choose a student'),
  sessionId: z.uuid('Choose a session'),
  routeId: z.uuid('Choose a route'),
  stopId: z.uuid('Choose a stop'),
  startsOn: dateSchema().optional(),
  endsOn: optionalDate,
  status: z.enum(['active', 'ended']).default('active'),
}).refine((v) => !v.endsOn || !v.startsOn || v.endsOn >= v.startsOn, { path: ['endsOn'], message: 'Must not be before the start date' });

export async function assignmentScope(auth: AuthContext): Promise<WhereOptions | undefined> {
  if (auth.can('transport.manage')) return undefined;
  if (auth.userType === 'student' || auth.userType === 'parent') {
    return ownedByStudentScope(auth);
  }
  return undefined;
}

export async function routeDetail(id: string) {
  const route = found(await TransportRoute.findByPk(id, {
    include: [
      { association: 'vehicle' },
      { association: 'driver' },
      { association: 'stops' },
    ],
  }), 'Route');
  const riders = await StudentTransport.findAll({
    where: { routeId: id, status: 'active' },
    include: [{ association: 'student', attributes: ['id', 'fullName', 'admissionNumber', 'phone'], paranoid: false }, { association: 'stop', attributes: ['id', 'name', 'sortOrder'] }, { association: 'session', attributes: ['id', 'name'] }],
  });
  const plain = route.get({ plain: true }) as unknown as Record<string, unknown> & { stops: { sortOrder: number }[] };
  plain.stops.sort((a, b) => a.sortOrder - b.sortOrder);
  return { ...plain, riders, occupied: riders.length };
}

export async function assignStudent(input: z.output<typeof assignmentSchema>) {
  return inTransaction(async () => {
    const student = found(await Student.findByPk(input.studentId), 'Student');
    if (input.status === 'active' && student.status !== 'active') throw unprocessable('Only active students can use transport');
    found(await AcademicSession.findByPk(input.sessionId), 'Session');
    // Locked, so two people cannot give away the last seat at the same time.
    found(await TransportRoute.findByPk(input.routeId, { lock: true }), 'Route');
    const route = found(await TransportRoute.findByPk(input.routeId, { include: [{ association: 'vehicle' }] }), 'Route');
    const stop = found(await TransportStop.findByPk(input.stopId), 'Stop');
    if (stop.routeId !== route.id) throw unprocessable('Choose a stop belonging to the selected route');

    const existing = await StudentTransport.findOne({ where: { studentId: input.studentId, sessionId: input.sessionId }, lock: true });
    if (input.status === 'active') {
      if (!route.isActive) throw unprocessable('This route is not in use');
      const vehicle = (route.get('vehicle') as InstanceType<typeof Vehicle> | null) ?? null;
      if (vehicle) {
        const count = await StudentTransport.count({ where: { routeId: route.id, status: 'active', ...(existing ? { id: { [Op.ne]: existing.id } } : {}) } });
        if (count >= vehicle.capacity) throw unprocessable(`This vehicle is full (${vehicle.capacity} seats)`);
      }
    }
    if (existing) {
      const before = existing.get({ plain: true });
      await existing.update({ routeId: input.routeId, stopId: input.stopId, startsOn: input.startsOn ?? existing.startsOn, endsOn: input.endsOn, status: input.status });
      await audit({ action: 'transport.assign_update', entityType: 'student_transport', entityId: existing.id, before, after: existing.get({ plain: true }) });
      return existing;
    }
    const created = await StudentTransport.create({ ...input, startsOn: input.startsOn ?? today() });
    await audit({ action: 'transport.assign', entityType: 'student_transport', entityId: created.id, after: created.get({ plain: true }) });
    return created;
  });
}

export async function studentTransportInfo(auth: AuthContext, studentId: string) {
  const student = await findStudent(auth, studentId);
  const records = await StudentTransport.findAll({
    where: { studentId: student.id },
    include: [
      { association: 'session' },
      { association: 'stop' },
      // Families need to know which bus and whom to call, not licences or addresses.
      { association: 'route', include: [{ association: 'vehicle', attributes: ['registrationNumber', 'model'] }, { association: 'driver', attributes: ['name', 'phone'] }] },
    ],
    order: [['createdAt', 'DESC']],
  });
  return records;
}

export async function studentPage(search: string, pageSize: number) {
  const like = { [Op.like]: `%${search.trim().replace(/[\\%_]/g, '\\$&')}%` };
  const where = { status: 'active', ...(search.trim() ? { [Op.or]: [{ fullName: like }, { admissionNumber: like }] } : {}) } as WhereOptions;
  const { rows, count } = await Student.findAndCountAll({ where, attributes: ['id', 'fullName', 'admissionNumber'], limit: pageSize, order: [['fullName', 'ASC']] });
  return new Paged(rows, { page: 1, pageSize, total: count });
}

const riders = (routeId: string) => StudentTransport.count({ where: { routeId, status: 'active' } });
export async function checkRoute(values: Partial<z.output<typeof routeSchema>>, current: Record<string, unknown> | null) {
  if (values.driverId) found(await Driver.findByPk(values.driverId), 'Driver');
  if (!values.vehicleId) return;
  const vehicle = found(await Vehicle.findByPk(values.vehicleId), 'Vehicle');
  const count = current ? await riders(current.id as string) : 0;
  if (count > vehicle.capacity) throw unprocessable(`${count} students use this route, but the vehicle has ${vehicle.capacity} seats`);
}
export async function checkVehicle(values: Partial<z.output<typeof vehicleSchema>>, current: Record<string, unknown> | null) {
  if (!current || values.capacity === undefined) return;
  for (const route of await TransportRoute.findAll({ where: { vehicleId: current.id as string } })) {
    const count = await riders(route.id);
    if (count > values.capacity) throw unprocessable(`${count} students use ${route.name} with this vehicle, so it needs at least ${count} seats`);
  }
}
export async function checkStop(values: Partial<z.output<typeof stopSchema>>, current: Record<string, unknown> | null) {
  if (!values.routeId) return;
  found(await TransportRoute.findByPk(values.routeId), 'Route');
  if (current && current.routeId !== values.routeId && (await StudentTransport.count({ where: { stopId: current.id as string } })))
    throw unprocessable('Students are assigned to this stop, so it cannot move to another route');
}
export const removeAssignment = (id: string) =>
  inTransaction(async () => {
    const row = found(await StudentTransport.findByPk(id, { lock: true }), 'Transport assignment');
    await row.destroy();
    await audit({ action: 'transport.unassign', entityType: 'student_transport', entityId: id, before: row.get({ plain: true }) });
  });
