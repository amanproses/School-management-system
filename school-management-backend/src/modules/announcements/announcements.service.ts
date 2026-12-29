import { Op, type WhereOptions } from 'sequelize';
import { z } from 'zod';
import { inTransaction } from '../../database/connection.ts';
import { Announcement, AnnouncementTarget, Notification, Parent, Role, SchoolClass, Section, Student, StudentEnrollment, StudentParent, User, UserRole } from '../../database/models/index.ts';
import { TARGET_TYPE } from '../../database/models/operations.ts';
import { audit } from '../../shared/audit.ts';
import type { AuthContext } from '../../shared/auth-context.ts';
import { found, unprocessable } from '../../shared/errors.ts';
import { Paged } from '../../shared/http/router.ts';
import { sendMail } from '../../shared/mail.ts';
import { onlySent, optionalDate, today } from '../../shared/person.ts';

export const targetSchema = z.object({
  targetType: z.enum(TARGET_TYPE),
  targetId: z.uuid().nullish().transform((v) => v ?? null),
  targetRole: z.string().trim().max(60).nullish().transform((v) => v || null),
}).refine((t) => (t.targetType === 'role' ? Boolean(t.targetRole) : Boolean(t.targetId)), 'Choose a target');

export const announcementSchema = z.object({
  title: z.string().trim().min(1, 'Enter a title').max(180),
  body: z.string().trim().min(1, 'Enter a message').max(10_000),
  category: z.enum(['general', 'academic', 'event', 'holiday', 'urgent']).default('general'),
  targetAll: z.boolean().default(true),
  expiresOn: optionalDate.refine((v) => v === null || v >= today(), 'Must not be in the past'),
  /** Also sends the notice to the email address of every recipient */
  sendEmail: z.boolean().default(false),
  targets: z.array(targetSchema).max(200).default([]),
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
      (t.targetType === 'section' && t.targetId && sectionIds.has(t.targetId)) ||
      (t.targetType === 'user' && t.targetId === auth.userId),
    );
    if (hit) visible.push(row.id);
  }
  return visible;
}

export async function announcementScope(auth: AuthContext): Promise<WhereOptions> {
  const ids = await visibleAnnouncementIds(auth);
  if (ids === null) return {};
  return { id: ids };
}

async function resolveRecipients(targetAll: boolean, targets: z.output<typeof targetSchema>[]): Promise<string[]> {
  if (targetAll) {
    return (await User.findAll({ where: { status: 'active' }, attributes: ['id'] })).map((u) => u.id);
  }
  const people = targets.filter((t) => t.targetType === 'user').map((t) => t.targetId!);
  const ids = new Set(people.length ? (await User.findAll({ where: { id: people, status: 'active' }, attributes: ['id'] })).map((u) => u.id) : []);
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

type Target = z.output<typeof targetSchema>;
type Row = InstanceType<typeof Announcement>;
const plainTargets = async (id: string): Promise<Target[]> =>
  (await AnnouncementTarget.findAll({ where: { announcementId: id } })).map(({ targetType, targetId, targetRole }) => ({ targetType, targetId, targetRole }));

async function validateTargets(targetAll: boolean, targets: Target[]) {
  if (targetAll) return;
  if (!targets.length) throw unprocessable('Choose who receives this announcement');
  const unique = (type: Target['targetType'], key: 'targetId' | 'targetRole' = 'targetId') => [...new Set(targets.filter((t) => t.targetType === type).map((t) => t[key]!))];
  const [roles, classes, sections, users] = [unique('role', 'targetRole'), unique('class'), unique('section'), unique('user')];
  if ((await Role.count({ where: { code: roles, isActive: true } })) !== roles.length) found(null, 'Role');
  if ((await SchoolClass.count({ where: { id: classes } })) !== classes.length) found(null, 'Class');
  if ((await Section.count({ where: { id: sections } })) !== sections.length) found(null, 'Section');
  if ((await User.count({ where: { id: users } })) !== users.length) found(null, 'User');
}

/** Tells every recipient inside the app and returns the email messages to send once the change is saved. */
async function notify(row: Row, targets: Target[]) {
  const userIds = await resolveRecipients(row.targetAll, targets);
  if (!userIds.length) return [];
  const snippet = row.body.length > 220 ? `${row.body.slice(0, 217)}...` : row.body;
  await Notification.bulkCreate(userIds.map((userId) => ({ userId, title: row.title, body: snippet, category: row.category, href: `/app/announcements/${row.id}` })));
  if (!row.sendEmail) return [];
  return (await User.findAll({ where: { id: userIds }, attributes: ['email'] })).map((u) => ({ to: u.email, subject: row.title, text: row.body }));
}
/** A large school has thousands of recipients, so mail goes out in small groups after the answer was sent. Failures are logged by sendMail. */
async function deliver(mails: Parameters<typeof sendMail>[0][]) {
  for (let i = 0; i < mails.length; i += 10) await Promise.all(mails.slice(i, i + 10).map(sendMail));
}
const saved = async (auth: AuthContext, work: () => Promise<{ id: string; mails: Parameters<typeof sendMail>[0][] }>) => {
  const { id, mails } = await inTransaction(work);
  void deliver(mails);
  return detail(auth, id);
};
const publishRow = async (row: Row, targets: Target[]) => {
  if (row.expiresOn && row.expiresOn < today()) throw unprocessable('The expiry date has already passed. Change it before publishing.');
  await row.update({ status: 'published', publishedAt: new Date() });
  return notify(row, targets);
};

export const createAnnouncement = (auth: AuthContext, { targets, publish, ...data }: z.output<typeof announcementSchema>) =>
  saved(auth, async () => {
    await validateTargets(data.targetAll, targets);
    const row = await Announcement.create({ ...data, createdBy: auth.userId, status: 'draft' });
    if (!data.targetAll) await AnnouncementTarget.bulkCreate(targets.map((t) => ({ announcementId: row.id, ...t })));
    const mails = publish ? await publishRow(row, targets) : [];
    await audit({ action: publish ? 'announcement.publish' : 'announcement.create', entityType: 'announcement', entityId: row.id, summary: row.title, after: row.get({ plain: true }) });
    return { id: row.id, mails };
  });

export const publishAnnouncement = (auth: AuthContext, id: string) =>
  saved(auth, async () => {
    const row = found(await Announcement.findByPk(id, { lock: true }), 'Announcement');
    if (row.status === 'published') return { id, mails: [] };
    const targets = await plainTargets(id);
    await validateTargets(row.targetAll, targets);
    const mails = await publishRow(row, targets);
    await audit({ action: 'announcement.publish', entityType: 'announcement', entityId: id, summary: row.title });
    return { id, mails };
  });

/** Wording, category and expiry can always be corrected. Who receives it is fixed once it was sent. */
export const updateAnnouncement = (auth: AuthContext, id: string, input: Partial<z.output<typeof announcementSchema>>, raw: unknown) =>
  saved(auth, async () => {
    const row = found(await Announcement.findByPk(id, { lock: true }), 'Announcement');
    const { targets, publish, ...data } = onlySent(input, raw);
    const audience = targets !== undefined || data.targetAll !== undefined || data.sendEmail !== undefined;
    if (audience && row.status !== 'draft') throw unprocessable('This announcement was already sent, so its recipients cannot change');
    const before = row.get({ plain: true });
    await row.update(data);
    if (audience) {
      const next = targets ?? (await plainTargets(id));
      await validateTargets(row.targetAll, next);
      await AnnouncementTarget.destroy({ where: { announcementId: id } });
      if (!row.targetAll) await AnnouncementTarget.bulkCreate(next.map((t) => ({ announcementId: id, ...t })));
    }
    const mails = publish && row.status !== 'published' ? await publishRow(row, await plainTargets(id)) : [];
    await audit({ action: 'announcement.update', entityType: 'announcement', entityId: id, summary: row.title, before, after: row.get({ plain: true }) });
    return { id, mails };
  });

export const removeAnnouncement = (id: string) =>
  inTransaction(async () => {
    const row = found(await Announcement.findByPk(id, { lock: true }), 'Announcement');
    await AnnouncementTarget.destroy({ where: { announcementId: id } });
    await Notification.destroy({ where: { href: `/app/announcements/${id}` } });
    await row.destroy();
    await audit({ action: 'announcement.delete', entityType: 'announcement', entityId: id, summary: row.title, before: row.get({ plain: true }) });
  });

export async function archiveAnnouncement(auth: AuthContext, id: string) {
  return inTransaction(async () => {
    const row = found(await Announcement.findByPk(id, { lock: true }), 'Announcement');
    await row.update({ status: 'archived' });
    await audit({ action: 'announcement.archive', entityType: 'announcement', entityId: row.id });
    return detail(auth, id);
  });
}

export async function detail(auth: AuthContext, id: string) {
  const scope = await announcementScope(auth);
  const row = found(await Announcement.findOne({ where: { [Op.and]: [{ id }, scope] }, include: [{ association: 'author', attributes: ['id', 'name'] }] }), 'Announcement').get({ plain: true });
  // Recipients would not know who else was written to, so only people who manage announcements see the list.
  if (!auth.can('announcement.manage')) return row;
  const targets = await plainTargets(id);
  const of = (type: Target['targetType']) => targets.filter((t) => t.targetType === type).map((t) => t.targetId!);
  const [roles, classes, sections, users] = await Promise.all([
    Role.findAll({ attributes: ['code', 'name'] }), SchoolClass.findAll({ where: { id: of('class') }, attributes: ['id', 'name'] }),
    Section.findAll({ where: { id: of('section') }, include: [{ association: 'class', attributes: ['name'] }] }), User.findAll({ where: { id: of('user') }, attributes: ['id', 'name'] }),
  ]);
  const names = new Map<string, string>([...roles.map((r) => [r.code, r.name] as const), ...classes.map((c) => [c.id, c.name] as const), ...sections.map((s) => [s.id, sectionLabel(s)] as const), ...users.map((u) => [u.id, u.name] as const)]);
  return { ...row, targets: targets.map((t) => ({ ...t, label: names.get(t.targetRole ?? t.targetId!) ?? 'Removed' })) };
}
const sectionLabel = (s: InstanceType<typeof Section>) => `${(s as unknown as { class: { name: string } }).class.name} – ${s.name}`;

/** Everything a notice can be addressed to, except single people, who are searched for. */
export async function audienceOptions() {
  const [roles, classes, sections] = await Promise.all([
    Role.findAll({ where: { isActive: true }, attributes: ['code', 'name'], order: [['name', 'ASC']] }),
    SchoolClass.findAll({ where: { isActive: true }, attributes: ['id', 'name'], order: [['sortOrder', 'ASC'], ['name', 'ASC']] }),
    Section.findAll({ where: { isActive: true }, include: [{ association: 'class', attributes: ['name'], required: true }], order: [['class', 'sortOrder', 'ASC'], ['class', 'name', 'ASC'], ['name', 'ASC']] }),
  ]);
  return { roles, classes, sections: sections.map((s) => ({ id: s.id, name: sectionLabel(s) })) };
}
export async function recipientPage(search: string, pageSize: number) {
  const like = { [Op.like]: `%${search.trim().replace(/[\\%_]/g, '\\$&')}%` };
  const where = { status: 'active', ...(search.trim() ? { [Op.or]: [{ name: like }, { email: like }] } : {}) } as WhereOptions;
  const { rows, count } = await User.findAndCountAll({ where, attributes: ['id', 'name', 'userType'], limit: pageSize, order: [['name', 'ASC']] });
  return new Paged(rows, { page: 1, pageSize, total: count });
}
