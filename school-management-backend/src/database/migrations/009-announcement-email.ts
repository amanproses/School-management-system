import type { Migration } from './helpers.ts';

export default {
  name: '009-announcement-email',
  up: async (qi) => {
    await qi.sequelize.query('ALTER TABLE announcements ADD COLUMN send_email TINYINT(1) NOT NULL DEFAULT 0 AFTER status');
  },
  down: async (qi) => {
    await qi.sequelize.query('ALTER TABLE announcements DROP COLUMN send_email');
  },
} satisfies Migration;
