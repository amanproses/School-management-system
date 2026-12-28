import { z } from 'zod';
import { inTransaction } from '../../database/connection.ts';
import { Parent, Role, Student, StudentParent, User } from '../../database/models/index.ts';
import { RELATIONS } from '../../database/models/people.ts';
import { audit } from '../../shared/audit.ts';
import { conflict, found, unprocessable } from '../../shared/errors.ts';
import { addressFields, optionalEmail, text } from '../../shared/person.ts';
import { createAccount } from '../users/users.service.ts';
import { phoneSchema } from '../users/users.validator.ts';

export const relationSchema = z.enum(RELATIONS);
export const parentSchema = z.object({ name: z.string().trim().min(2, 'Enter the full name').max(150), phone: phoneSchema, email: optionalEmail, occupation: text(100), ...addressFields });
/** Either an existing parent, so brothers and sisters share one record, or a new one. */
export const guardianSchema = z.object({ parentId: z.uuid().optional(), parent: parentSchema.optional(), relation: relationSchema, isPrimary: z.boolean().default(true) })
  .refine((v) => Boolean(v.parentId) !== Boolean(v.parent), { path: ['parentId'], message: 'Choose an existing parent or enter a new one' });
export type GuardianInput = z.output<typeof guardianSchema>;

export async function createParent(input: z.output<typeof parentSchema>) {
  const row = await Parent.create(input);
  await audit({ action: 'parent.create', entityType: 'parent', entityId: row.id, summary: row.name, after: row.get({ plain: true }) });
  return row;
}
export async function linkGuardian(studentId: string, input: GuardianInput) {
  const parent = input.parentId ? found(await Parent.findByPk(input.parentId), 'Parent') : await createParent(input.parent!);
  if (await StudentParent.findOne({ where: { studentId, parentId: parent.id } })) throw conflict(`${parent.name} is already linked to this student`);
  const isPrimary = input.isPrimary || (await StudentParent.count({ where: { studentId } })) === 0;
  if (isPrimary) await StudentParent.update({ isPrimary: false }, { where: { studentId } });
  const link = await StudentParent.create({ studentId, parentId: parent.id, relation: input.relation, isPrimary });
  await audit({ action: 'parent.link', entityType: 'student', entityId: studentId, summary: parent.name, after: { parent: parent.name, relation: input.relation, isPrimary } });
  return link;
}
export const unlink = (linkId: string) =>
  inTransaction(async () => {
    const link = found(await StudentParent.findByPk(linkId, { include: [{ association: 'parent' }] }), 'Parent link');
    const others = await StudentParent.findAll({ where: { studentId: link.studentId }, order: [['createdAt', 'ASC']] });
    if (others.length === 1) throw unprocessable('A student needs at least one linked parent. Link another parent first.');
    await link.destroy();
    if (link.isPrimary) await others.find((o) => o.id !== link.id)!.update({ isPrimary: true });
    await audit({ action: 'parent.unlink', entityType: 'student', entityId: link.studentId, summary: (link.get('parent') as { name: string } | null)?.name });
  });

/** Gives a parent or student a portal account. The role is fixed by the kind of record, never chosen by the caller. */
export async function openPortalAccount(kind: 'parent' | 'student', id: string, email: string) {
  const invitation = await inTransaction(async () => {
    const row = found(kind === 'parent' ? await Parent.findByPk(id, { lock: true }) : await Student.findByPk(id, { lock: true }), kind === 'parent' ? 'Parent' : 'Student');
    if (row.userId) throw conflict('This person already has an account');
    if (kind === 'student' && (row as InstanceType<typeof Student>).status !== 'active') throw unprocessable('Only active students can have an account');
    const role = found(await Role.findOne({ where: { code: kind } }), 'Role');
    const name = kind === 'parent' ? (row as InstanceType<typeof Parent>).name : (row as InstanceType<typeof Student>).fullName;
    const account = await createAccount({ name, email, phone: row.phone, userType: kind, roleIds: [role.id] });
    await (row as InstanceType<typeof Parent>).update({ userId: account.user.id, email: row.email ?? email });
    await audit({ action: `${kind}.account`, entityType: kind, entityId: id, summary: name, after: { email } });
    return account.invitation;
  });
  return { invitationSent: await invitation.send() };
}
export async function getParent(id: string) {
  const parent = found(await Parent.findByPk(id), 'Parent');
  const [links, user] = await Promise.all([
    StudentParent.findAll({ where: { parentId: id }, include: [{ association: 'student', attributes: ['id', 'fullName', 'admissionNumber', 'status'] }] }),
    parent.userId ? User.findByPk(parent.userId, { attributes: ['id', 'email', 'status', 'lastLoginAt'] }) : null,
  ]);
  return { ...parent.get({ plain: true }), account: user, children: links };
}
