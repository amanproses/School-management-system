import { z } from 'zod';
import { passwordSchema } from '../../shared/password.ts';

export const emailSchema = z.email().max(190).transform((v) => v.toLowerCase());
export const loginSchema = z.object({ email: emailSchema, password: z.string().min(1).max(128) });
export const forgotSchema = z.object({ email: emailSchema });
export const tokenPasswordSchema = z.object({ token: z.string().min(20).max(100), password: passwordSchema });
export const tokenQuery = z.object({ token: z.string().min(20).max(100) });
export const changePasswordSchema = z.object({ currentPassword: z.string().min(1).max(128), newPassword: passwordSchema });
export const sessionParams = z.object({ id: z.uuid() });
