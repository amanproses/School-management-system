import { z } from 'zod';
import { inTransaction } from '../../database/connection.ts';
import { PlatformSetting } from '../../database/models/index.ts';
import { audit } from '../../shared/audit.ts';

export const settingsSchema = z.object({
  registrationsOpen: z.boolean(), supportEmail: z.union([z.email(), z.literal('')]), supportPhone: z.string().trim().max(30),
});
type Settings = z.output<typeof settingsSchema>;
const defaults: Settings = { registrationsOpen: true, supportEmail: '', supportPhone: '' };

export async function getSettings(): Promise<Settings> {
  const rows = await PlatformSetting.findAll({ where: { key: Object.keys(defaults) } });
  return settingsSchema.parse({ ...defaults, ...Object.fromEntries(rows.map((r) => [r.key, r.value])) });
}
export const saveSettings = (values: Settings) =>
  inTransaction(async () => {
    const before = await getSettings();
    for (const [key, value] of Object.entries(values)) {
      const [row, created] = await PlatformSetting.findOrCreate({ where: { key }, defaults: { key, value } });
      if (!created) await row.update({ value });
    }
    await audit({ action: 'platform.settings', entityType: 'platform_settings', before, after: values });
    return values;
  });
