import { Op } from 'sequelize';
import { z } from 'zod';
import { Notification } from '../../database/models/index.ts';
import { found } from '../../shared/errors.ts';
import { createRouter, idParams } from '../../shared/http/router.ts';

export const notificationRoutes = createRouter('/notifications');
const r = notificationRoutes;

const member = { access: 'school-member', reason: 'Every signed-in member manages only their own notifications' } as const;

r.get('/', { ...member, query: z.object({ unreadOnly: z.enum(['true', 'false']).optional(), limit: z.coerce.number().int().min(1).max(100).default(30) }) }, async ({ auth, query }) => {
  const where = { userId: auth.userId, ...(query.unreadOnly === 'true' ? { readAt: null } : {}) };
  const [items, unread] = await Promise.all([
    Notification.findAll({ where, order: [['createdAt', 'DESC']], limit: query.limit }),
    Notification.count({ where: { userId: auth.userId, readAt: null } }),
  ]);
  return { items, unread };
});

r.post('/read-all', member, async ({ auth }) => {
  await Notification.update({ readAt: new Date() }, { where: { userId: auth.userId, readAt: null } });
  return { ok: true };
});

r.post('/:id/read', { ...member, params: idParams }, async ({ auth, params }) => {
  const row = found(await Notification.findOne({ where: { id: params.id, userId: auth.userId } }), 'Notification');
  if (!row.readAt) await row.update({ readAt: new Date() });
  return row;
});

r.delete('/:id', { ...member, params: idParams }, async ({ auth, params }) => {
  const row = found(await Notification.findOne({ where: { id: params.id, userId: auth.userId } }), 'Notification');
  await row.destroy();
});

export async function clearOldReadNotifications(days = 90) {
  const cutoff = new Date(Date.now() - days * 86_400_000);
  await Notification.destroy({ where: { readAt: { [Op.lt]: cutoff } } });
}
