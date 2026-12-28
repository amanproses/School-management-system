import { sequelize } from './connection.ts';
import { migrator } from './migrator.ts';
import { seedBase } from './seeders/base.ts';
import { seedDemo } from './seeders/demo.ts';

const commands: Record<string, () => Promise<unknown>> = {
  migrate: () => migrator.up(),
  rollback: () => migrator.down(),
  status: async () => {
    const [done, pending] = [await migrator.executed(), await migrator.pending()];
    done.forEach((m) => console.log(`applied  ${m.name}`));
    pending.forEach((m) => console.log(`pending  ${m.name}`));
  },
  seed: seedBase,
  'seed-demo': seedDemo,
};

const run = commands[process.argv[2] ?? ''];
if (!run) {
  console.error(`Usage: cli.ts <${Object.keys(commands).join('|')}>`);
  process.exitCode = 1;
} else {
  try {
    await run();
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  } finally {
    await sequelize.close();
  }
}
