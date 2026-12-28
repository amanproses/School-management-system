import { Decimal } from 'decimal.js';
import { z } from 'zod';

/** Amounts travel as strings with two decimals. Floating point is never used for money. */
export const amountSchema = z.string().regex(/^\d{1,10}(\.\d{1,2})?$/, 'Enter an amount such as 1500.00').refine((v) => new Decimal(v).gt(0), 'Must be more than zero').transform((v) => new Decimal(v).toFixed(2));
export const sum = (values: Iterable<Decimal.Value>) => [...values].reduce<Decimal>((total, v) => total.plus(v), new Decimal(0));
export const money = (value: Decimal.Value) => new Decimal(value).toFixed(2);
export { Decimal };
