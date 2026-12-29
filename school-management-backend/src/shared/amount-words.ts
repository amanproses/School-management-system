import { Decimal } from './money.ts';

const small = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const tens = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const units: [number, string][] = [[10_000_000, 'crore'], [100_000, 'lakh'], [1000, 'thousand'], [100, 'hundred']];

function words(n: number): string {
  if (n < 20) return small[n]!;
  if (n < 100) return [tens[Math.floor(n / 10)], small[n % 10]].filter(Boolean).join('-');
  const [size, name] = units.find(([s]) => n >= s)!;
  return [words(Math.floor(n / size)), name, words(n % size)].filter(Boolean).join(' ');
}
/** Rupees written out, as receipts in India show them. Other currencies give null, because their number names differ. */
export function amountInWords(amount: string, currency: string): string | null {
  if (currency !== 'INR') return null;
  const paise = new Decimal(amount).times(100).toNumber();
  const [rupees, rest] = [Math.floor(paise / 100), paise % 100];
  const parts = [rupees || !rest ? `${words(rupees) || 'zero'} ${rupees === 1 ? 'rupee' : 'rupees'}` : '', rest ? `${words(rest)} paise` : ''];
  return `${parts.filter(Boolean).join(' and ')} only`.replace(/^./, (m) => m.toUpperCase());
}
