"use client";
import { createContext, use, useId, type ComponentProps, type ReactNode } from "react";
import { Controller, type Control, type FieldPath, type FieldValues, type UseFormSetError } from "react-hook-form";
import { toast } from "sonner";
import type { z } from "zod";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { ApiError, messageOf } from "@/lib/api";
import { limitsOf, type Limits } from "@/lib/limits";
import { cn } from "@/lib/utils";

/** Inputs hold text while the submitted values may be numbers or null, so the output type is left open. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
interface Base<T extends FieldValues> { control: Control<T, any, any>; name: FieldPath<T>; label: string; hint?: string; required?: boolean; className?: string }

export function FieldShell({ id, label, hint, error, count, required, className, children }: { /** How much of a long text is used */ count?: string; id: string; label: string; hint?: string; error?: string; required?: boolean; className?: string; children: ReactNode }) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <Label htmlFor={id} className="text-xs font-medium text-secondary-foreground">
        {label}
        {required && <span aria-hidden className="text-destructive">*</span>}
      </Label>
      {children}
      {(error || hint || count) && (
        <div className="flex items-start justify-between gap-3 text-xs">
          {error ? <p id={`${id}-note`} role="alert" className="text-destructive">{error}</p> : hint ? <p id={`${id}-note`} className="text-muted-foreground">{hint}</p> : <span />}
          {count && <span aria-hidden className="shrink-0 text-muted-foreground tabular-nums">{count}</span>}
        </div>
      )}
    </div>
  );
}
const SchemaContext = createContext<z.ZodType | undefined>(undefined);
/** Gives the inputs of a form the limits of its schema: type, smallest and largest value, step and length. */
export const FormLimits = ({ schema, children }: { schema: z.ZodType; children: ReactNode }) => <SchemaContext value={schema}>{children}</SchemaContext>;

type NativeProps = Pick<ComponentProps<"input">, "type" | "min" | "max" | "step" | "maxLength" | "inputMode" | "onKeyDown" | "onWheel">;
/** Browser attributes for a set of limits. Number boxes ignore letters, and scrolling the page over one does not change it. */
export function nativeProps({ input, min, max, int, maxLength }: Limits): NativeProps {
  if (input === "number" || input === "money") {
    const refused = new Set(["e", "E", "+", ...(Number(min) >= 0 ? ["-"] : []), ...(int ? [".", ","] : [])]);
    return {
      type: "number", inputMode: int ? "numeric" : "decimal", min, max, step: int ? 1 : 0.01,
      onKeyDown: (e) => { if (refused.has(e.key) && !e.ctrlKey && !e.metaKey) e.preventDefault(); },
      onWheel: (e) => e.currentTarget.blur(),
    };
  }
  if (input === "digits") return { type: "text", inputMode: "numeric", maxLength, onKeyDown: (e) => { if (e.key.length === 1 && !/\d/.test(e.key) && !e.ctrlKey && !e.metaKey) e.preventDefault(); } };
  if (input === "date" || input === "time") return { type: input, min, max };
  return { type: input ?? "text", maxLength };
}
const wholeRange = ({ input, min, max, int }: Limits) => (input === "number" && int && min !== undefined && max !== undefined ? `${Number(min).toLocaleString("en-IN")} to ${Number(max).toLocaleString("en-IN")}` : undefined);

interface TextFieldProps<T extends FieldValues> extends Base<T> { multiline?: boolean; /** Narrower than the schema, for rules that depend on other fields */ limits?: Limits }
export function TextField<T extends FieldValues>({ control, name, label, hint, required, className, multiline, limits: own, ...input }: TextFieldProps<T> & Omit<ComponentProps<"input">, "name" | "className">) {
  const id = useId();
  const schema = use(SchemaContext);
  const limits = { ...limitsOf(schema, name), ...own };
  const native = nativeProps(limits);
  const note = hint ?? wholeRange(limits);
  return (
    <Controller control={control} name={name} render={({ field, fieldState }) => {
      const value = (field.value ?? "") as string;
      const shared = { ...field, value, id, "aria-invalid": fieldState.invalid || undefined, "aria-describedby": fieldState.error || note ? `${id}-note` : undefined, "aria-required": required || undefined };
      const count = multiline && limits.maxLength && value.length > limits.maxLength * 0.8 ? `${value.length} / ${limits.maxLength}` : undefined;
      // A password field stays one, whatever its schema says about length.
      const box = <Input {...native} {...input} type={input.type === "password" ? "password" : native.type === "text" ? (input.type ?? "text") : native.type} {...shared} className={limits.input === "money" ? "pl-7" : undefined} />;
      return (
        <FieldShell {...{ id, label, hint: note, required, className, count }} error={fieldState.error?.message}>
          {multiline ? <Textarea {...shared} disabled={input.disabled} maxLength={limits.maxLength} placeholder={input.placeholder} rows={3} />
            : limits.input === "money" ? <div className="relative"><span aria-hidden className="pointer-events-none absolute inset-y-0 left-2.5 flex items-center text-sm text-muted-foreground">₹</span>{box}</div> : box}
        </FieldShell>
      );
    }} />
  );
}
export interface Option { value: string; label: string }
export function SelectField<T extends FieldValues>({ control, name, label, hint, required, className, options, placeholder = "Select", disabled }: Base<T> & { options: Option[]; placeholder?: string; disabled?: boolean }) {
  const id = useId();
  return (
    <Controller control={control} name={name} render={({ field, fieldState }) => (
      <FieldShell {...{ id, label, hint, required, className }} error={fieldState.error?.message}>
        <Select items={options} value={field.value || null} onValueChange={field.onChange} disabled={disabled}>
          <SelectTrigger id={id} ref={field.ref} onBlur={field.onBlur} aria-invalid={fieldState.invalid || undefined} className="w-full"><SelectValue placeholder={placeholder} /></SelectTrigger>
          <SelectContent>{!required && field.value && <SelectItem value={null} className="text-muted-foreground">None</SelectItem>}{options.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}</SelectContent>
        </Select>
      </FieldShell>
    )} />
  );
}
export function CheckboxGroupField<T extends FieldValues>({ control, name, label, hint, required, className, options }: Base<T> & { options: (Option & { description?: string | null })[] }) {
  const id = useId();
  return (
    <Controller control={control} name={name} render={({ field, fieldState }) => {
      const selected = (field.value ?? []) as string[];
      return (
        <fieldset className={cn("space-y-1.5", className)}>
          <legend className="text-xs font-medium text-secondary-foreground">{label}{required && <span aria-hidden className="text-destructive">*</span>}</legend>
          <div className="max-h-56 divide-y overflow-y-auto rounded-md border">
            {options.map((o) => (
              <label key={o.value} htmlFor={`${id}-${o.value}`} className="flex cursor-pointer items-start gap-2.5 px-3 py-2 hover:bg-muted/60">
                <Checkbox id={`${id}-${o.value}`} className="mt-0.5" checked={selected.includes(o.value)} onCheckedChange={(on) => field.onChange(on ? [...selected, o.value] : selected.filter((v) => v !== o.value))} />
                <span className="text-sm">{o.label}{o.description && <span className="block text-xs text-muted-foreground">{o.description}</span>}</span>
              </label>
            ))}
          </div>
          {fieldState.error ? <p role="alert" className="text-xs text-destructive">{fieldState.error.message}</p> : hint && <p className="text-xs text-muted-foreground">{hint}</p>}
        </fieldset>
      );
    }} />
  );
}
export function SwitchField<T extends FieldValues>({ control, name, label, hint, className }: Base<T>) {
  const id = useId();
  return (
    <Controller control={control} name={name} render={({ field }) => (
      <div className={cn("flex items-start justify-between gap-3", className)}>
        <div><Label htmlFor={id} className="text-sm">{label}</Label>{hint && <p className="text-xs text-muted-foreground">{hint}</p>}</div>
        <Switch id={id} checked={Boolean(field.value)} onCheckedChange={field.onChange} />
      </div>
    )} />
  );
}
/** Puts server validation messages next to their fields. Anything else becomes a toast. */
export function showFormError<T extends FieldValues>(error: unknown, setError: UseFormSetError<T>, fields: readonly FieldPath<T>[]) {
  const issues = error instanceof ApiError ? error.issues.filter((i) => (fields as readonly string[]).includes(i.path)) : [];
  issues.forEach((i, index) => setError(i.path as FieldPath<T>, { message: i.message }, { shouldFocus: index === 0 }));
  if (!issues.length) toast.error(messageOf(error));
}
