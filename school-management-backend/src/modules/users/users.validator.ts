import { z } from 'zod';
import { emailSchema } from '../auth/auth.validator.ts';

export const phoneSchema = z.string().trim().regex(/^[+\d][\d\s-]{6,19}$/, 'Enter a valid phone number');
const roleIds = z.array(z.uuid()).min(1, 'Choose at least one role').max(10);
export const createUserSchema = z.object({ name: z.string().trim().min(2).max(150), email: emailSchema, phone: phoneSchema.nullish(), roleIds });
export const updateUserSchema = z.object({ name: z.string().trim().min(2).max(150), email: emailSchema, phone: phoneSchema.nullish() }).partial();
export const userRolesSchema = z.object({ roleIds });
export const userStatusSchema = z.object({ status: z.enum(['active', 'inactive']) });
