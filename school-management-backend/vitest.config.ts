import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Each worker has its own database, so test files run at the same time without sharing data.
    pool: 'forks', maxWorkers: 4,
    globalSetup: './tests/helpers/global-setup.ts',
    setupFiles: './tests/helpers/setup.ts',
    testTimeout: 20_000, hookTimeout: 30_000,
  },
});
