import { z } from "zod";

/** Same rules as the API, so problems show before sending. The API still decides. */
export const newPassword = z.string().min(10, "Use at least 10 characters").max(128).regex(/[A-Za-z]/, "Include a letter").regex(/\d/, "Include a number");
export const loginSchema = z.object({ email: z.email("Enter a valid email address").max(190, "Use at most 190 characters"), password: z.string().min(1, "Enter your password").max(128) });
export const emailOnlySchema = loginSchema.pick({ email: true });
const matches = (v: { password: string; confirm: string }) => v.password === v.confirm;
export const setPasswordSchema = z.object({ password: newPassword, confirm: z.string() }).refine(matches, { path: ["confirm"], message: "The passwords do not match" });
export const changePasswordSchema = z.object({ currentPassword: z.string().min(1, "Enter your current password").max(128), password: newPassword, confirm: z.string() })
  .refine(matches, { path: ["confirm"], message: "The passwords do not match" });

/** Only paths inside the application are followed after sign-in. */
export const safeNext = (next: string | null | undefined) => (next && /^\/app(\/[\w\-/]*)?$/.test(next) ? next : "/app");
