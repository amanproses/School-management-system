import core from './001-core.ts';
import academicSetup from './002-academic-setup.ts';
import feeSetup from './003-fee-setup.ts';
import people from './004-people.ts';
import classroom from './005-classroom.ts';
import fees from './006-fees.ts';
import exams from './007-exams.ts';
import operations from './008-operations.ts';
import announcementEmail from './009-announcement-email.ts';
import type { Migration } from './helpers.ts';

/** Ordered. Never edit a migration that has been released; add a new one. */
export const migrations: Migration[] = [core, academicSetup, feeSetup, people, classroom, fees, exams, operations, announcementEmail];
