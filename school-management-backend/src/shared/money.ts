import { Decimal } from 'decimal.js';
import { z } from 'zod';

/** Amounts travel as strings with two decimals. Floating point is never used for money. */
/** The largest single amount. Thirty of them still fit the DECIMAL(12,2) totals. */
export const MAX_AMOUNT = '99999999.99';
const decimalText = z.string().trim().regex(/^\d{1,8}(\.\d{1,2})?$/, 'Enter an amount such as 1500.00, up to 99999999.99');
export const amountSchema = decimalText.refine((v) => new Decimal(v).gt(0), 'Must be more than zero').transform((v) => new Decimal(v).toFixed(2));
/** For prices and fines that may be free. */
export const amountOrZeroSchema = decimalText.transform((v) => new Decimal(v).toFixed(2));
export const sum = (values: Iterable<Decimal.Value>) => [...values].reduce<Decimal>((total, v) => total.plus(v), new Decimal(0));
export const money = (value: Decimal.Value) => new Decimal(value).toFixed(2);
export { Decimal };
