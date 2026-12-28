import { afterAll } from 'vitest';
import { TEST_DATABASES, useTestEnv } from './env.ts';

useTestEnv(TEST_DATABASES[(Number(process.env.VITEST_POOL_ID ?? 1) - 1) % TEST_DATABASES.length]!);
afterAll(async () => {
  const { sequelize } = await import('../../src/database/connection.ts');
  await sequelize.close();
});
