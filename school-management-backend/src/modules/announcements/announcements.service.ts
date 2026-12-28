import { Op, type WhereOptions } from 'sequelize';
import { z } from 'zod';
import { inTransaction } from '../../database/connection.ts';
import { Announcement, AnnouncementTarget, Notification, Parent, Role, SchoolClass, Section, Student, StudentEnrollment, StudentParent, User, UserRole } from '../../database/models/index.ts';
import { audit } from '../../shared/audit.ts';
import type { AuthContext } from '../../shared/auth-context.ts';
import { found, unprocessable } from '../../shared/errors.ts';
import { optionalDate, today } from '../../shared/person.ts';

export const targetSchema = z.object({
  targetType: z.enum(['role', 'class', 'section']),
  targetId: z.uuid().nullish().transform((v) => v ?? null),
  targetRole: z.string().trim().max(60).nullish().transform((v) => v || null),
}).refine((t) => (t.targetType === 'role' ? Boolean(t.targetRole) : Boolean(t.targetId)), 'Choose a target');

export const announcementSchema = z.object({
  title: z.string().trim().min(1, 'Enter a title').max(180),
  body: z.string().trim().min(1, 'Enter a message').max(10_000),
  category: z.enum(['general', 'academic', 'event', 'holiday', 'urgent']).default('general'),
  targetAll: z.boolean().default(true),
  expiresOn: optionalDate,
  targets: z.array(targetSchema).max(50).default([]),
  publish: z.boolean().default(false),
});

async function visibleAnnouncementIds(auth: AuthContext): Promise<string[] | null> {
  if (auth.can('announcement.manage')) return null;
  const rows = await Announcement.findAll({
    where: {
      status: 'published',
      [Op.or]: [{ expiresOn: null }, { expiresOn: { [Op.gte]: today() } }],
    },
    include: [{ association: 'targets' }],
    attributes: ['id', 'targetAll'],
  });
  const userRoles = await UserRole.findAll({ where: { userId: auth.userId }, attributes: ['roleId'] });
  const roles = userRoles.length ? await Role.findAll({ where: { id: userRoles.map((ur) => ur.roleId), isActive: true }, attributes: ['code'] }) : [];
  const roleCodes = new Set(roles.map((r) => r.code));
  const classIds = new Set<string>();
  const sectionIds = new Set<string>();
  if (auth.userType === 'student') {
    const student = await Student.findOne({ where: { userId: auth.userId }, attributes: ['id'] });
    if (student) {
      const enrollments = await StudentEnrollment.findAll({ where: { studentId: student.id, status: 'active' }, attributes: ['classId', 'sectionId'] });
      for (const e of enrollments) { classIds.add(e.classId); sectionIds.add(e.sectionId); }
    }
  } else if (auth.userType === 'parent') {
    const parent = await Parent.findOne({ where: { userId: auth.userId }, attributes: ['id'] });
    if (parent) {
      const links = await StudentParent.findAll({ where: { parentId: parent.id }, attributes: ['studentId'] });
      const enrollments = links.length ? await StudentEnrollment.findAll({ where: { studentId: links.map((l) => l.studentId), status: 'active' }, attributes: ['classId', 'sectionId'] }) : [];
      for (const e of enrollments) { classIds.add(e.classId); sectionIds.add(e.sectionId); }
    }
  }
  const visible: string[] = [];
  for (const row of rows) {
    if (row.targetAll) { visible.push(row.id); continue; }
    const targets = (row.get('targets') as InstanceType<typeof AnnouncementTarget>[] | undefined) ?? [];
    const hit = targets.some((t) =>
      (t.targetType === 'role' && t.targetRole && roleCodes.has(t.targetRole)) ||
      (t.targetType === 'class' && t.targetId && classIds.has(t.targetId)) ||
      (t.targetType === 'section' && t.targetId && sectionIds.has(t.targetId)),
    );
    if (hit) visible.push(row.id);
  }
  return visible;
}

export async function announcementScope(auth: AuthContext): Promise<WhereOptions> {
  const ids = await visibleAnnouncementIds(auth);
  if (ids === null) return {};
  return { id: { [Op.in]: ids.length ? ids : ['__none__'] } };
}

async function resolveRecipients(targetAll: boolean, targets: z.output<typeof targetSchema>[]): Promise<string[]> {
  if (targetAll) {
    return (await User.findAll({ where: { status: 'active' }, attributes: ['id'] })).map((u) => u.id);
  }
  const ids = new Set<string>();
  const roleCodes = targets.filter((t) => t.targetType === 'role' && t.targetRole).map((t) => t.targetRole!);
  if (roleCodes.length) {
    const roles = await Role.findAll({ where: { code: roleCodes, isActive: true }, attributes: ['id'] });
    if (roles.length) {
      const links = await UserRole.findAll({ where: { roleId: roles.map((r) => r.id) }, attributes: ['userId'] });
      const active = await User.findAll({ where: { id: links.map((l) => l.userId), status: 'active' }, attributes: ['id'] });
      for (const u of active) ids.add(u.id);
    }
  }
  const classIds = targets.filter((t) => t.targetType === 'class' && t.targetId).map((t) => t.targetId!);
  const sectionIds = targets.filter((t) => t.targetType === 'section' && t.targetId).map((t) => t.targetId!);
  if (classIds.length || sectionIds.length) {
    const where: WhereOptions = {
      status: 'active',
      [Op.or]: [
        ...(classIds.length ? [{ classId: classIds }] : []),
        ...(sectionIds.length ? [{ sectionId: sectionIds }] : []),
      ],
    };
    const enrollments = await StudentEnrollment.findAll({ where, attributes: ['studentId'] });
    const studentIds = [...new Set(enrollments.map((e) => e.studentId))];
    if (studentIds.length) {
      const students = await Student.findAll({ where: { id: studentIds }, attributes: ['userId'] });
      for (const s of students) if (s.userId) ids.add(s.userId);
      const links = await StudentParent.findAll({ where: { studentId: studentIds }, include: [{ association: 'parent', attributes: ['userId'] }] });
      for (const l of links) {
        const p = l.get('parent') as { userId: string | null } | null;
        if (p?.userId) ids.add(p.userId);
      }
    }
  }
  return [...ids];
}

async function validateTargets(targetAll: boolean, targets: z.output<typeof targetSchema>[]) {
  if (!targetAll && targets.length === 0) throw unprocessable('Choose who receives this announcement');
  for (const t of targets) {
    if (t.targetType === 'class' && t.targetId) found(await SchoolClass.findByPk(t.targetId), 'Class');
    if (t.targetType === 'section' && t.targetId) found(await Section.findByPk(t.targetId), 'Section');
  }
}

async function fanOutNotifications(announcement: InstanceType<typeof Announcement>, targets: z.output<typeof targetSchema>[]) {
  const userIds = await resolveRecipients(announcement.targetAll, targets);
  if (!userIds.length) return;
  const snippet = announcement.body.length > 220 ? `${announcement.body.slice(0, 217)}...` : announcement.body;
  await Notification.bulkCreate(userIds.map((userId) => ({
    userId, title: announcement.title, body: snippet, category: announcement.category, href: `/app/announcements/${announcement.id}`,
  })));
}

export async function createAnnouncement(auth: AuthContext, input: z.output<typeof announcementSchema>) {
  return inTransaction(async () => {
    await validateTargets(input.targetAll, input.targets);
    const { targets, publish, ...data } = input;
    const row = await Announcement.create({
      ...data, createdBy: auth.userId,
      status: publish ? 'published' : 'draft',
      publishedAt: publish ? new Date() : null,
    });
    if (!row.targetAll && targets.length) {
      await AnnouncementTarget.bulkCreate(targets.map((t) => ({ announcementId: row.id, ...t })));
    }
    if (publish) await fanOutNotifications(row, targets);
    await audit({ action: publish ? 'announcement.publish' : 'announcement.create', entityType: 'announcement', entityId: row.id, after: row.get({ plain: true }) });
    return detail(auth, row.id);
  });
}

export async function publishAnnouncement(auth: AuthContext, id: string) {
  return inTransaction(async () => {
    const row = found(await Announcement.findByPk(id, { lock: true, include: [{ association: 'targets' }] }), 'Announcement');
    if (row.status === 'published') return detail(auth, id);
    await row.update({ status: 'published', publishedAt: new Date() });
    const targets = ((row.get('targets') as InstanceType<typeof AnnouncementTarget>[] | undefined) ?? []).map((t) => ({
      targetType: t.targetType, targetId: t.targetId, targetRole: t.targetRole,
    }));
    await fanOutNotifications(row, targets);
    await audit({ action: 'announcement.publish', entityType: 'announcement', entityId: row.id });
    return detail(auth, id);
  });
}

export async function archiveAnnouncement(auth: AuthContext, id: string) {
  return inTransaction(async () => {
    const row = found(await Announcement.findByPk(id, { lock: true }), 'Announcement');
    await row.update({ status: 'archived' });
    await audit({ action: 'announcement.archive', entityType: 'announcement', entityId: row.id });
    return detail(auth, id);
  });
}

export async function updateAnnouncement(auth: AuthContext, id: string, input: Partial<z.output<typeof announcementSchema>>) {
  return inTransaction(async () => {
    const row = found(await Announcement.findByPk(id, { lock: true }), 'Announcement');
    const targetAll = input.targetAll ?? row.targetAll;
    const targets = input.targets ?? ((await AnnouncementTarget.findAll({ where: { announcementId: id } })).map((t) => ({
      targetType: t.targetType, targetId: t.targetId, targetRole: t.targetRole,
    })));
    await validateTargets(targetAll, targets);
    const { targets: nextTargets, publish, ...data } = input;
    await row.update({
      ...data, targetAll,
      ...(publish && row.status !== 'published' ? { status: 'published', publishedAt: new Date() } : {}),
    });
    if (nextTargets !== undefined) {
      await AnnouncementTarget.destroy({ where: { announcementId: id } });
      if (!targetAll && nextTargets.length) {
        await AnnouncementTarget.bulkCreate(nextTargets.map((t) => ({ announcementId: id, ...t })));
      }
    }
    if (publish && row.status === 'published') await fanOutNotifications(row, targets);
    await audit({ action: 'announcement.update', entityType: 'announcement', entityId: row.id, after: row.get({ plain: true }) });
    return detail(auth, id);
  });
}

export async function detail(auth: AuthContext, id: string) {
  const scope = await announcementScope(auth);
  return found(await Announcement.findOne({
    where: { [Op.and]: [{ id }, scope] },
    include: [{ association: 'author', attributes: ['id', 'name'] }, { association: 'targets' }],
  }), 'Announcement');
}
