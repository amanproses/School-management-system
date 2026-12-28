import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { TEST_DATABASES } from './env.ts';

const run = promisify(execFile);
export default async function setup() {
  await Promise.all(TEST_DATABASES.map((db) => run(process.execPath, ['--import', 'tsx', 'tests/helpers/prepare-db.ts', db])));
}
