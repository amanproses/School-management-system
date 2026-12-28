import { Announcement } from '../../database/models/index.ts';
import { found } from '../../shared/errors.ts';
import { gridRoutes } from '../../shared/grid/export.ts';
import { createRouter, idParams } from '../../shared/http/router.ts';
import * as service from './announcements.service.ts';

export const announcementRoutes = createRouter('/announcements');
const r = announcementRoutes;
const view = { access: 'school', permission: 'announcement.view' } as const;
const manage = { access: 'school', permission: 'announcement.manage' } as const;
const byId = { params: idParams };

gridRoutes(r, '/', {
  name: 'announcements', title: 'Announcements', model: Announcement, defaultSort: 'createdAt:desc',
  include: [{ association: 'author', attributes: ['id', 'name'] }],
  fields: {
    title: { label: 'Title', type: 'text', searchable: true },
    category: { label: 'Category', type: 'enum' },
    status: { label: 'Status', type: 'enum' },
    authorName: { label: 'Posted by', type: 'text', path: 'author.name' },
    publishedAt: { label: 'Published', type: 'datetime' },
    expiresOn: { label: 'Expires', type: 'date' },
    targetAll: { label: 'Everyone', type: 'boolean' },
    createdAt: { label: 'Created', type: 'datetime' },
  },
  extra: (row) => ({ body: row.body }),
}, { ...view, scope: service.announcementScope });

r.get('/:id', { ...view, ...byId }, ({ auth, params }) => service.detail(auth, params.id));
r.post('/', { ...manage, body: service.announcementSchema, status: 201 }, ({ auth, body }) => service.createAnnouncement(auth, body));
r.patch('/:id', { ...manage, ...byId, body: service.announcementSchema.partial() }, ({ auth, params, body }) => service.updateAnnouncement(auth, params.id, body));
r.post('/:id/publish', { ...manage, ...byId }, ({ auth, params }) => service.publishAnnouncement(auth, params.id));
r.post('/:id/archive', { ...manage, ...byId }, ({ auth, params }) => service.archiveAnnouncement(auth, params.id));
r.delete('/:id', { ...manage, ...byId }, async ({ params }) => {
  const row = found(await Announcement.findByPk(params.id), 'Announcement');
  await row.destroy();
});
