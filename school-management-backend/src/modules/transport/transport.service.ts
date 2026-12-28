import { Op, type WhereOptions } from 'sequelize';
import { z } from 'zod';
import { inTransaction } from '../../database/connection.ts';
import { AcademicSession, Driver, Student, StudentTransport, TransportRoute, TransportStop, Vehicle } from '../../database/models/index.ts';
import { audit } from '../../shared/audit.ts';
import type { AuthContext } from '../../shared/auth-context.ts';
import { found, unprocessable } from '../../shared/errors.ts';
import { amountSchema } from '../../shared/money.ts';
import { optionalDate, optionalId, text, today } from '../../shared/person.ts';
import { findStudent } from '../students/student-scope.ts';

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
  phone: z.string().trim().min(5, 'Enter a phone number').max(30),
  licenseNumber: z.string().trim().min(1, 'Enter a license number').max(60),
  licenseExpiresOn: optionalDate,
  address: text(255),
  status: z.enum(['active', 'inactive']).default('active'),
});
export const routeSchema = z.object({
  name: z.string().trim().min(1, 'Enter a name').max(120),
  vehicleId: optionalId,
  driverId: optionalId,
  monthlyFee: amountSchema.default('0.00'),
  morningStart: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/).nullish().transform((v) => v || null),
  afternoonStart: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/).nullish().transform((v) => v || null),
  isActive: z.boolean().default(true),
});
export const stopSchema = z.object({
  routeId: z.uuid('Choose a route'),
  name: z.string().trim().min(1, 'Enter a stop name').max(120),
  pickupTime: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/).nullish().transform((v) => v || null),
  dropTime: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/).nullish().transform((v) => v || null),
  sortOrder: z.coerce.number().int().min(0).max(1000).default(0),
  monthlyFee: z.preprocess((v) => (v === '' ? null : v), amountSchema.nullish()).transform((v) => v ?? null),
});
export const assignmentSchema = z.object({
  studentId: z.uuid('Choose a student'),
  sessionId: z.uuid('Choose a session'),
  routeId: z.uuid('Choose a route'),
  stopId: z.uuid('Choose a stop'),
  startsOn: z.iso.date().optional(),
  endsOn: optionalDate,
  status: z.enum(['active', 'ended']).default('active'),
});

export async function assignmentScope(auth: AuthContext): Promise<WhereOptions | undefined> {
  if (auth.can('transport.manage')) return undefined;
  if (auth.userType === 'student' || auth.userType === 'parent') {
    const scope = await import('../students/student-scope.ts').then((m) => m.ownedByStudentScope(auth));
    return scope;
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
    include: [{ association: 'student', paranoid: false }, { association: 'stop' }, { association: 'session' }],
  });
  const plain = route.get({ plain: true }) as unknown as Record<string, unknown> & { stops: { sortOrder: number }[] };
  plain.stops.sort((a, b) => a.sortOrder - b.sortOrder);
  return { ...plain, riders, occupied: riders.length };
}

export async function assignStudent(input: z.output<typeof assignmentSchema>) {
  return inTransaction(async () => {
    found(await Student.findByPk(input.studentId), 'Student');
    found(await AcademicSession.findByPk(input.sessionId), 'Session');
    const route = found(await TransportRoute.findByPk(input.routeId, { include: [{ association: 'vehicle' }] }), 'Route');
    const stop = found(await TransportStop.findByPk(input.stopId), 'Stop');
    if (stop.routeId !== route.id) throw unprocessable('Choose a stop belonging to the selected route');

    const existing = await StudentTransport.findOne({ where: { studentId: input.studentId, sessionId: input.sessionId }, lock: true });
    if (input.status === 'active') {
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
      { association: 'route', include: [{ association: 'vehicle' }, { association: 'driver' }] },
    ],
    order: [['createdAt', 'DESC']],
  });
  return records;
}

export async function searchStudentsForTransport(search = '') {
  const q = search.trim();
  const where: WhereOptions = { status: 'active', ...(q ? { [Op.or]: [{ fullName: { [Op.like]: `%${q}%` } }, { admissionNumber: { [Op.like]: `%${q}%` } }] } : {}) };
  return Student.findAll({ where, attributes: ['id', 'fullName', 'admissionNumber'], limit: 25, order: [['fullName', 'ASC']] });
}

export async function checkRouteRefs(values: Partial<z.output<typeof routeSchema>>) {
  if (values.vehicleId) found(await Vehicle.findByPk(values.vehicleId), 'Vehicle');
  if (values.driverId) found(await Driver.findByPk(values.driverId), 'Driver');
}
