import { z } from "zod";

/**
 * Inputs hold text. These turn an empty box into null and typed digits into numbers.
 * The limits here are also what the inputs show: see `lib/limits.ts`. The API applies the same ones.
 */
export const optionalText = (max = 255) => z.string().trim().max(max, `Use at most ${max} characters`).nullish().transform((v) => v || null);
export const requiredText = (what: string, max = 100) => z.string({ error: `Enter ${what}` }).trim().min(1, `Enter ${what}`).max(max, `Use at most ${max} characters`);
export const reasonText = requiredText("a reason", 500).min(3, "Give a reason");
const digits = (v: unknown) => (v === "" || v === null || v === undefined ? null : Number(v));
const whole = (min: number, max: number) => z.number("Enter a number").int("Enter a whole number").min(min, `Must be at least ${min}`).max(max, `Must be at most ${max}`);
export const optionalInt = (min: number, max: number) => z.preprocess(digits, whole(min, max).nullable());
export const requiredInt = (min: number, max: number) => z.preprocess(digits, whole(min, max));

export const FIRST_DAY = "1900-01-01";
export const LAST_DAY = "2100-12-31";
export const requiredDate = z.string("Choose a date").regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a date").refine((v) => v >= FIRST_DAY && v <= LAST_DAY, "Enter a year between 1900 and 2100").meta({ input: "date", min: FIRST_DAY, max: LAST_DAY });
export const requiredTime = z.string("Enter a time").regex(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/, "Enter a time").meta({ input: "time" });
export const codeText = requiredText("a code", 20).regex(/^[\w-]+$/, "Use letters, numbers and hyphens");

/** The largest single amount the API accepts */
export const MAX_AMOUNT = 99_999_999.99;
const decimal = z.string("Enter an amount").trim().min(1, "Enter an amount").regex(/^\d+(\.\d{1,2})?$/, "Enter an amount such as 1500.00").refine((v) => Number(v) <= MAX_AMOUNT, "Must be at most 99999999.99");
export const amountText = decimal.refine((v) => Number(v) > 0, "Must be more than zero").meta({ input: "money", min: 0.01, max: MAX_AMOUNT });
/** For prices and fines that may be free */
export const amountOrZero = decimal.meta({ input: "money", min: 0, max: MAX_AMOUNT });
/** Marks have at most two decimals and never pass 9999.99 */
export const markText = z.string("Enter marks").trim().regex(/^\d{1,4}(\.\d{1,2})?$/, "Enter marks such as 20").meta({ input: "number", min: 0, max: 9999.99 });

export const phoneText = z.string("Enter a phone number").trim().regex(/^[+\d][\d\s-]{6,19}$/, "Enter a valid phone number").meta({ input: "tel", maxLength: 20 });
export const emailText = z.email("Enter a valid email address").max(190, "Use at most 190 characters").meta({ input: "email", maxLength: 190 });
export const pinText = z.string().trim().regex(/^[1-9]\d{5}$/, "Enter a 6-digit PIN code").meta({ input: "digits", maxLength: 6 });
export const choice = (what: string) => z.string(`Choose ${what}`).min(1, `Choose ${what}`);

const blankOr = <T extends z.ZodType>(schema: T) => z.union([z.literal("").transform(() => null), z.null(), schema]);
export const optionalPhone = blankOr(phoneText);
export const optionalEmail = blankOr(emailText);
export const optionalDate = blankOr(requiredDate);
export const optionalTime = blankOr(requiredTime);
export const optionalAmount = blankOr(amountText);
export const optionalAmountOrZero = blankOr(amountOrZero);
export const optionalMark = blankOr(markText);
export const optionalPin = blankOr(pinText);
export const optionalChoice = z.union([z.literal("").transform(() => null), z.null(), z.string()]);

/** Adds money as whole paise, because 0.1 + 0.2 is not 0.3 in floating point. */
export const toPaise = (amount: string) => {
  const m = /^(\d{1,10})(?:\.(\d{1,2}))?$/.exec(amount.trim());
  return m ? Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0")) : 0;
};
export const fromPaise = (paise: number) => (paise / 100).toFixed(2);
