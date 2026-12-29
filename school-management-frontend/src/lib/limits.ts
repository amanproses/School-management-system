import type { z } from "zod";
import { localToday } from "./format";

/** What an input needs to know about its rules, so the browser can help while typing. The schema still decides. */
export interface Limits {
  /** The input the value needs. Text when nothing else is known. */
  input?: "number" | "money" | "date" | "time" | "tel" | "email" | "url" | "digits";
  min?: number | string;
  max?: number | string;
  /** Whole numbers only */
  int?: boolean;
  maxLength?: number;
}
interface Def { type: string; innerType?: z.ZodType; in?: z.ZodType; out?: z.ZodType; options?: z.ZodType[]; shape?: Record<string, z.ZodType>; element?: z.ZodType }
const defOf = (schema: z.ZodType) => (schema as unknown as { def: Def }).def;
/** `today` in a limit means the day the form is shown. */
const day = (v: number | string | undefined) => (v === "today" ? localToday() : v);

function field(schema: z.ZodType, key: string): z.ZodType | undefined {
  const def = defOf(schema);
  if (def.shape) return def.shape[key];
  if (def.element) return def.element;
  if (def.innerType) return field(def.innerType, key);
  if (def.in) return field(def.in, key) ?? (def.out && field(def.out, key));
  for (const o of def.options ?? []) { const found = field(o, key); if (found) return found; }
  return undefined;
}
function read(schema: z.ZodType): Limits {
  const def = defOf(schema);
  const known = (schema.meta() ?? {}) as Limits;
  const own: Limits = known.input ? { ...known, min: day(known.min), max: day(known.max) } : {};
  if (def.type === "number") {
    const n = schema as unknown as { minValue: number | null; maxValue: number | null; isInt: boolean };
    const real = (v: number | null) => (v !== null && Number.isFinite(v) && Math.abs(v) < Number.MAX_SAFE_INTEGER ? v : undefined);
    return { input: "number", min: real(n.minValue), max: real(n.maxValue), int: n.isInt, ...own };
  }
  if (def.type === "string") return { maxLength: (schema as unknown as { maxLength: number | null }).maxLength ?? undefined, ...own };
  if (def.innerType) return { ...read(def.innerType), ...own };
  // preprocess() keeps the real rules on the way out, transform() on the way in.
  if (def.type === "pipe") return { ...read(defOf(def.in!).type === "transform" ? def.out! : def.in!), ...own };
  if (def.options) return { ...def.options.map(read).find((l) => l.input || l.maxLength), ...own };
  return own;
}
/** Limits of one field. Paths of repeated rows look like `items.0.amount`. */
export function limitsOf(schema: z.ZodType | undefined, path: string): Limits {
  let at = schema;
  for (const key of path.split(".")) at = at && field(at, key);
  return at ? read(at) : {};
}
