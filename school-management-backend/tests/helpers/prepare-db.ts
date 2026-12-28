import { useTestEnv } from './env.ts';

const database = process.argv[2]!;
if (!/^sms_test(_\d)?$/.test(database)) throw new Error('Refusing to clear a database that is not a test database');
useTestEnv(database);
const { sequelize } = await import('../../src/database/connection.ts');
const { migrator } = await import('../../src/database/migrator.ts');
const { seedBase } = await import('../../src/database/seeders/base.ts');

await migrator.up();
await sequelize.transaction(async (transaction) => {
  await sequelize.query('SET FOREIGN_KEY_CHECKS = 0', { transaction });
  const [tables] = (await sequelize.query("SELECT table_name AS name FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name <> 'schema_migrations'", { transaction })) as [{ name: string }[], unknown];
  for (const { name } of tables) await sequelize.query(`DELETE FROM \`${name}\``, { transaction });
  await sequelize.query('SET FOREIGN_KEY_CHECKS = 1', { transaction });
});
await seedBase();
await sequelize.close();
