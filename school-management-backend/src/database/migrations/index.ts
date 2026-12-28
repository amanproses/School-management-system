import core from './001-core.ts';
import academicSetup from './002-academic-setup.ts';
import feeSetup from './003-fee-setup.ts';
import type { Migration } from './helpers.ts';

/** Ordered. Never edit a migration that has been released; add a new one. */
export const migrations: Migration[] = [core, academicSetup, feeSetup];
