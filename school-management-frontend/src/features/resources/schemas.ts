import { z } from "zod";

/** Inputs hold text. These turn an empty box into null and typed digits into numbers. */
export const optionalText = (max = 255) => z.string().trim().max(max, `Use at most ${max} characters`).nullish().transform((v) => v || null);
export const requiredText = (what: string, max = 100) => z.string({ error: `Enter ${what}` }).trim().min(1, `Enter ${what}`).max(max, `Use at most ${max} characters`);
const digits = (v: unknown) => (v === "" || v === null || v === undefined ? null : Number(v));
export const optionalInt = (min: number, max: number) => z.preprocess(digits, z.number("Enter a number").int("Enter a whole number").min(min, `Must be at least ${min}`).max(max, `Must be at most ${max}`).nullable());
export const requiredInt = (min: number, max: number) => z.preprocess(digits, z.number("Enter a number").int("Enter a whole number").min(min, `Must be at least ${min}`).max(max, `Must be at most ${max}`));
export const requiredDate = z.string("Choose a date").regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a date");
export const codeText = requiredText("a code", 20).regex(/^[\w-]+$/, "Use letters, numbers and hyphens");
export const amountText = z.string("Enter an amount").trim().regex(/^\d{1,10}(\.\d{1,2})?$/, "Enter an amount such as 1500.00").refine((v) => Number(v) > 0, "Must be more than zero");
export const phoneText = z.string("Enter a phone number").trim().regex(/^[+\d][\d\s-]{6,19}$/, "Enter a valid phone number");
export const emailText = z.email("Enter a valid email address");
export const choice = (what: string) => z.string(`Choose ${what}`).min(1, `Choose ${what}`);

/** Adds money as whole paise, because 0.1 + 0.2 is not 0.3 in floating point. */
export const toPaise = (amount: string) => {
  const m = /^(\d{1,10})(?:\.(\d{1,2}))?$/.exec(amount.trim());
  return m ? Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0")) : 0;
};
export const fromPaise = (paise: number) => (paise / 100).toFixed(2);
export const optionalPhone = z.union([z.literal("").transform(() => null), z.null(), phoneText]);
export const optionalEmail = z.union([z.literal("").transform(() => null), z.null(), emailText]);
export const optionalDate = z.union([z.literal("").transform(() => null), z.null(), requiredDate]);
export const optionalChoice = z.union([z.literal("").transform(() => null), z.null(), z.string()]);
