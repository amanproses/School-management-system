import argon2 from 'argon2';
import { z } from 'zod';

export const passwordSchema = z
  .string()
  .min(10, 'Use at least 10 characters')
  .max(128)
  .regex(/[A-Za-z]/, 'Include a letter')
  .regex(/\d/, 'Include a number');

const options = { type: argon2.argon2id, memoryCost: 19_456, timeCost: 2, parallelism: 1 } as const;
export const hashPassword = (password: string) => argon2.hash(password, options);

let dummy: Promise<string> | undefined;
/** Always does the hashing work, so response time does not reveal whether an account exists. */
export async function verifyPassword(hash: string | null | undefined, password: string): Promise<boolean> {
  dummy ??= hashPassword('no-such-account');
  const ok = await argon2.verify(hash ?? (await dummy), password);
  return ok && Boolean(hash);
}
