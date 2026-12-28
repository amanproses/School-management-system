"use client";
import { useId, type ComponentProps, type ReactNode } from "react";
import { Controller, type Control, type FieldPath, type FieldValues, type UseFormSetError } from "react-hook-form";
import { toast } from "sonner";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { ApiError, messageOf } from "@/lib/api";
import { cn } from "@/lib/utils";

/** Inputs hold text while the submitted values may be numbers or null, so the output type is left open. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
interface Base<T extends FieldValues> { control: Control<T, any, any>; name: FieldPath<T>; label: string; hint?: string; required?: boolean; className?: string }

export function FieldShell({ id, label, hint, error, required, className, children }: { id: string; label: string; hint?: string; error?: string; required?: boolean; className?: string; children: ReactNode }) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <Label htmlFor={id} className="text-xs font-medium text-secondary-foreground">
        {label}
        {required && <span aria-hidden className="text-destructive">*</span>}
      </Label>
      {children}
      {error ? <p id={`${id}-note`} role="alert" className="text-xs text-destructive">{error}</p> : hint ? <p id={`${id}-note`} className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}
export function TextField<T extends FieldValues>({ control, name, label, hint, required, className, multiline, ...input }: Base<T> & { multiline?: boolean } & Omit<ComponentProps<"input">, "name" | "className">) {
  const id = useId();
  return (
    <Controller control={control} name={name} render={({ field, fieldState }) => {
      const shared = { ...field, value: field.value ?? "", id, "aria-invalid": fieldState.invalid || undefined, "aria-describedby": fieldState.error || hint ? `${id}-note` : undefined, "aria-required": required || undefined };
      return (
        <FieldShell {...{ id, label, hint, required, className }} error={fieldState.error?.message}>
          {multiline ? <Textarea {...shared} placeholder={input.placeholder} rows={3} /> : <Input {...input} {...shared} />}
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
