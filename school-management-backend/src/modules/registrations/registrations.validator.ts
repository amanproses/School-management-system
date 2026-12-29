import { z } from 'zod';
import { validPostalCode } from '../../shared/person.ts';
import { emailSchema } from '../auth/auth.validator.ts';
import { phoneSchema } from '../users/users.validator.ts';

const optional = (max: number) => z.string().trim().max(max).nullish().transform((v) => v || null);
export const registrationSchema = z.object({
  schoolName: z.string().trim().min(3, 'Enter the school name').max(200), schoolEmail: emailSchema, schoolPhone: phoneSchema,
  addressLine: optional(255), city: optional(100), state: optional(100), postalCode: optional(20), country: z.string().trim().min(2).max(100).default('India'),
  board: optional(60), expectedStudents: z.number().int().min(1).max(100_000).nullish(),
  adminName: z.string().trim().min(2, 'Enter the full name').max(150), adminEmail: emailSchema, adminPhone: phoneSchema,
}).refine((v) => validPostalCode(v.postalCode, v.country), { path: ['postalCode'], message: 'Enter a valid PIN or postal code' });
export type RegistrationInput = z.output<typeof registrationSchema>;
export const approveSchema = z.object({ code: z.string().trim().min(3).max(20).regex(/^[A-Za-z0-9-]+$/, 'Use letters, numbers and hyphens').transform((v) => v.toUpperCase()), planId: z.uuid() });
export const rejectSchema = z.object({ reason: z.string().trim().min(5, 'Explain why, so the school can act on it').max(500) });
