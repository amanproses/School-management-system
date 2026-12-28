import { z } from 'zod';
import { StoredFile } from '../database/models/index.ts';
import { GENDERS } from '../database/models/people.ts';
import type { FileCategory } from '../modules/files/files.service.ts';
import { phoneSchema } from '../modules/users/users.validator.ts';
import type { AuthContext } from './auth-context.ts';
import { notFound } from './errors.ts';

const blankToNull = (v: unknown) => (v === '' ? null : v);
export const text = (max: number) => z.string().trim().max(max).nullish().transform((v) => v || null);
export const optionalPhone = z.preprocess(blankToNull, phoneSchema.nullish()).transform((v) => v ?? null);
export const optionalEmail = z.preprocess(blankToNull, z.email().max(190).nullish()).transform((v) => v?.toLowerCase() ?? null);
export const optionalDate = z.preprocess(blankToNull, z.iso.date().nullish()).transform((v) => v ?? null);
export const optionalId = z.preprocess(blankToNull, z.uuid().nullish()).transform((v) => v ?? null);
export const today = () => new Date().toISOString().slice(0, 10);
const past = (v: string | null) => v === null || (v <= today() && v > '1900-01-01');

export const personFields = {
  firstName: z.string().trim().min(1, 'Enter the first name').max(80), lastName: text(80),
  gender: z.preprocess(blankToNull, z.enum(GENDERS).nullish()).transform((v) => v ?? null), dateOfBirth: optionalDate.refine(past, 'Enter a date in the past'),
};
export const addressFields = { addressLine: text(255), city: text(100), state: text(100), postalCode: text(20) };
export const fullName = (p: { firstName: string; lastName?: string | null }) => [p.firstName, p.lastName].filter(Boolean).join(' ');

/** On update only the fields that were sent may change, because missing optional fields are read as null. */
export const onlySent = <T extends object>(values: T, body: unknown) => Object.fromEntries(Object.entries(values).filter(([k]) => k in (body as object))) as Partial<T>;

/** A file may only be attached by the person who uploaded it. Otherwise a guessed id would reveal another record's file. */
export async function claimFile(auth: AuthContext, id: string | null | undefined, category: FileCategory, current?: string | null) {
  if (!id || id === current) return;
  if (!(await StoredFile.findOne({ where: { id, category, uploadedBy: auth.userId } }))) throw notFound('File');
}
