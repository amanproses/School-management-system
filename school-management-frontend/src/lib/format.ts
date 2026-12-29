/** School dates are plain calendar dates, so they are never shifted by a time zone. */
export function formatDate(value: string | null | undefined, locale = "en-IN") {
  if (!value) return "";
  return new Intl.DateTimeFormat(locale, { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${value.slice(0, 10)}T00:00:00Z`));
}
export function formatDateTime(value: string | null | undefined, locale = "en-IN", timeZone?: string) {
  if (!value) return "";
  return new Intl.DateTimeFormat(locale, { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone }).format(new Date(value));
}
export const formatMoney = (value: string | number | null | undefined, currency = "INR", locale = "en-IN") =>
  value === null || value === undefined ? "" : new Intl.NumberFormat(locale, { style: "currency", currency }).format(Number(value));
export const humanize = (value: string) => value.replaceAll("_", " ").replace(/^./, (m) => m.toUpperCase());
export const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join("");
/** Today where the user is, as a plain calendar date. */
export const localToday = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 10); };
/** A plain calendar date some days later, or earlier with a negative number. */
export const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
/** Short money for headline figures and chart axes, such as ₹1.2L. The full amount belongs next to it or in a table. */
export const shortMoney = (value: string | number, currency = "INR", locale = "en-IN") => new Intl.NumberFormat(locale, { style: "currency", currency, notation: "compact", maximumFractionDigits: 1 }).format(Number(value));
/** `2026-12` as `Dec 2026` */
export const formatMonth = (month: string, locale = "en-IN") => new Intl.DateTimeFormat(locale, { month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}-01T00:00:00Z`));
