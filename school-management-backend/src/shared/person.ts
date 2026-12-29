import { z } from 'zod';
import { StoredFile } from '../database/models/index.ts';
import { GENDERS } from '../database/models/people.ts';
import type { FileCategory } from '../modules/files/files.service.ts';
import { phoneSchema } from '../modules/users/users.validator.ts';
import type { AuthContext } from './auth-context.ts';
import { getContext } from './context.ts';
import { notFound } from './errors.ts';

const blankToNull = (v: unknown) => (v === '' ? null : v);
/** A real calendar date in a range that makes sense for a school. */
export const dateSchema = (message = 'Choose a date') => z.iso.date(message).refine((v) => v >= '1900-01-01' && v <= '2100-12-31', 'Enter a year between 1900 and 2100');
/** Times are kept as HH:MM:SS. Seconds are never asked for. */
export const timeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/, 'Enter a time').transform((v) => `${v.slice(0, 5)}:00`);
export const optionalTime = z.preprocess(blankToNull, timeSchema.nullish()).transform((v) => v ?? null);
export const text = (max: number) => z.string().trim().max(max).nullish().transform((v) => v || null);
export const optionalPhone = z.preprocess(blankToNull, phoneSchema.nullish()).transform((v) => v ?? null);
export const optionalEmail = z.preprocess(blankToNull, z.email().max(190).nullish()).transform((v) => v?.toLowerCase() ?? null);
export const optionalDate = z.preprocess(blankToNull, dateSchema().nullish()).transform((v) => v ?? null);
export const optionalId = z.preprocess(blankToNull, z.uuid().nullish()).transform((v) => v ?? null);
/** The calendar date at the school, not at the server. Without a school it is the UTC date. */
export const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: getContext()?.timezone ?? 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
export const addDays = (date: string, days: number) => new Date(Date.parse(date) + days * 86_400_000).toISOString().slice(0, 10);
export const yearsAgo = (years: number) => `${Number(today().slice(0, 4)) - years}${today().slice(4)}`.replace(/02-29$/, '02-28');
const past = (v: string | null) => v === null || (v <= today() && v > '1900-01-01');

export const personFields = {
  firstName: z.string().trim().min(1, 'Enter the first name').max(80), lastName: text(80),
  gender: z.preprocess(blankToNull, z.enum(GENDERS).nullish()).transform((v) => v ?? null), dateOfBirth: optionalDate.refine(past, 'Enter a date in the past'),
};
const PIN = /^[1-9]\d{5}$/;
export const addressFields = { addressLine: text(255), city: text(100), state: text(100), postalCode: text(20).refine((v) => v === null || PIN.test(v), 'Enter a 6-digit PIN code') };
/** Schools may state another country, whose codes look different. */
export const validPostalCode = (code: string | null | undefined, country: string) => !code || (country.toLowerCase() === 'india' ? PIN : /^[A-Za-z0-9][A-Za-z0-9 -]{2,9}$/).test(code);
export const fullName = (p: { firstName: string; lastName?: string | null }) => [p.firstName, p.lastName].filter(Boolean).join(' ');

/** On update only the fields that were sent may change, because missing optional fields are read as null. */
export const onlySent = <T extends object>(values: T, body: unknown) => Object.fromEntries(Object.entries(values).filter(([k]) => k in (body as object))) as Partial<T>;

/** A file may only be attached by the person who uploaded it. Otherwise a guessed id would reveal another record's file. */
export async function claimFile(auth: AuthContext, id: string | null | undefined, category: FileCategory, current?: string | null) {
  if (!id || id === current) return;
  if (!(await StoredFile.findOne({ where: { id, category, uploadedBy: auth.userId } }))) throw notFound('File');
}
