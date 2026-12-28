"use client";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useId, useRef, type ReactNode } from "react";
import { useController, useForm, useWatch, type Resolver } from "react-hook-form";
import type { z } from "zod";
import { LoadingButton } from "@/components/feedback/loaders";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { ApiError, api } from "@/lib/api";
import { cn } from "@/lib/utils";
import { CheckboxGroupField, SelectField, showFormError, SwitchField, TextField, type Option } from "./fields";
import { LookupField, type Lookup } from "./lookup-field";

export type Values = Record<string, unknown>;
export interface Source { endpoint: string; label?: (row: Values) => string; /** Chosen for the user when the field is still empty */ preselect?: (row: Values) => boolean }
export interface FormField {
  name: string;
  label: string;
  kind?: "text" | "multiline" | "number" | "date" | "time" | "select" | "switch" | "email" | "tel" | "checkboxes";
  options?: Option[];
  /** Loads the choices of a menu from a list endpoint */
  source?: Source;
  /** Searches a long list instead of loading a menu */
  lookup?: Lookup;
  /** Name of the record already chosen in a search field */
  chosenLabel?: string;
  /** Field of the edited record that holds that name */
  chosenFrom?: string;
  required?: boolean;
  hint?: string;
  placeholder?: string;
  /** Set on create, then fixed */
  createOnly?: boolean;
  /** Uses the full width in a two-column form */
  wide?: boolean;
  showIf?: (values: Values) => boolean;
}
export interface FieldGroup { title?: string; fields: FormField[] }
type FormSchema = z.ZodType<Values, Values>;
/** Lets a plain object schema be used where the field names are only known at run time. */
export const formSchema = (schema: z.ZodType) => schema as unknown as FormSchema;

export function useOptions(source: Source | undefined) {
  return useQuery({
    queryKey: ["grid", source?.endpoint, "options"], enabled: Boolean(source),
    queryFn: async () => (await api.page<Values & { id: string }>(`${source!.endpoint}${source!.endpoint.includes("?") ? "&" : "?"}pageSize=100`)).rows.map((r) => ({ value: r.id, label: source!.label?.(r) ?? String(r.name), row: r as Values })),
  });
}
function SourceSelect({ source, ...props }: { source: Source } & Omit<Parameters<typeof SelectField>[0], "options">) {
  const { data, error } = useOptions(source);
  const { field } = useController({ control: props.control, name: props.name });
  const suggested = useRef(false);
  useEffect(() => {
    if (!data || !source.preselect || suggested.current) return;
    suggested.current = true;
    const match = data.find((o) => source.preselect!(o.row));
    if (!field.value && match) field.onChange(match.value);
  }, [data, source, field]);
  return <SelectField {...props} options={data ?? []} hint={error ? "The choices could not be loaded. Close and try again." : props.hint} placeholder={data?.length === 0 ? "Nothing to choose yet" : "Select"} />;
}

interface FormProps {
  groups: FieldGroup[];
  schema: FormSchema;
  defaults?: Values;
  /** The record being edited */
  record?: Values;
  submitLabel: string;
  destructive?: boolean;
  onSubmit: (values: Values) => Promise<unknown>;
  onCancel: () => void;
  /** Maps a server field path to the form field that caused it */
  aliases?: Record<string, string>;
  /** "sheet" fills a side panel and keeps the buttons in view */
  layout: "sheet" | "page";
  children?: ReactNode;
}
export function RecordForm({ groups, schema, defaults = {}, record, submitLabel, destructive, onSubmit, onCancel, aliases = {}, layout, children }: FormProps) {
  const heading = useId();
  const all = groups.flatMap((g) => g.fields);
  const { control, handleSubmit, setError, formState } = useForm<Values, unknown, Values>({
    resolver: zodResolver(schema as never) as unknown as Resolver<Values, unknown, Values>,
    defaultValues: Object.fromEntries(all.map((f) => [f.name, record?.[f.name] ?? defaults[f.name] ?? (f.kind === "switch" ? false : f.kind === "checkboxes" ? [] : "")])),
  });
  const values = useWatch({ control }) as Values;
  const submit = handleSubmit(async (v) => {
    try {
      const fixed = new Set(record ? all.filter((f) => f.createOnly).map((f) => f.name) : []);
      await onSubmit(Object.fromEntries(Object.entries(v).filter(([k]) => !fixed.has(k))));
    } catch (error) {
      const mapped = error instanceof ApiError ? new ApiError(error.status, error.code, error.message, error.issues.map((i) => ({ ...i, path: aliases[i.path] ?? i.path })), error.requestId) : error;
      showFormError(mapped, setError, all.map((f) => f.name));
    }
  });
  const field = (f: FormField) => {
    if (f.showIf && !f.showIf(values)) return null;
    const shared = { control, name: f.name, label: f.label, hint: f.hint, required: f.required, className: f.wide || f.kind === "multiline" || f.kind === "checkboxes" ? "sm:col-span-full" : undefined };
    const disabled = Boolean(record && f.createOnly);
    if (f.lookup) return <LookupField key={f.name} {...shared} lookup={f.lookup} initialLabel={f.chosenLabel ?? (f.chosenFrom && (record?.[f.chosenFrom] as string | undefined))} disabled={disabled} />;
    if (f.kind === "checkboxes") return <CheckboxGroupField key={f.name} {...shared} options={f.options ?? []} />;
    if (f.source) return <SourceSelect key={f.name} {...shared} source={f.source} disabled={disabled} />;
    if (f.kind === "select") return <SelectField key={f.name} {...shared} options={f.options ?? []} disabled={disabled} />;
    if (f.kind === "switch") return <SwitchField key={f.name} {...shared} className="sm:col-span-full" />;
    return <TextField key={f.name} {...shared} disabled={disabled} placeholder={f.placeholder} multiline={f.kind === "multiline"} type={f.kind === "multiline" ? undefined : (f.kind ?? "text")} />;
  };
  const buttons = <><Button type="button" variant="outline" onClick={onCancel}>Cancel</Button><LoadingButton type="submit" variant={destructive ? "destructive" : "default"} loading={formState.isSubmitting}>{submitLabel}</LoadingButton></>;
  const body = groups.map((g, i) => {
    const fields = g.fields.map(field);
    if (!fields.some(Boolean)) return null;
    return (
      <section key={g.title ?? i} aria-labelledby={g.title ? `${heading}-${i}` : undefined} className={cn(layout === "page" && "rounded-lg border bg-card p-4")}>
        {g.title && <h2 id={`${heading}-${i}`} className="mb-3 text-sm font-semibold">{g.title}</h2>}
        <div className={cn("grid items-start gap-4", layout === "page" ? "sm:grid-cols-2 lg:grid-cols-3" : g.fields.length > 5 && "sm:grid-cols-2")}>{fields}</div>
      </section>
    );
  });
  return layout === "page" ? (
    <form onSubmit={(e) => void submit(e)} noValidate className="max-w-4xl space-y-4">{children}{body}<div className="flex justify-end gap-2">{buttons}</div></form>
  ) : (
    <form onSubmit={(e) => void submit(e)} noValidate className="flex min-h-0 flex-1 flex-col">
      <div className="flex-1 space-y-6 overflow-y-auto p-4">{body}{children}</div>
      <SheetFooter className="flex-row justify-end border-t">{buttons}</SheetFooter>
    </form>
  );
}
/** A form in a side panel. It closes itself once the change is saved. */
export function FormSheet({ title, description, onClose, onSubmit, wide, ...form }: Omit<FormProps, "layout" | "onCancel"> & { title: string; description: string; onClose: () => void; wide?: boolean }) {
  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent className={cn("gap-0 data-[side=right]:w-full", wide ? "data-[side=right]:sm:max-w-xl" : "data-[side=right]:sm:max-w-md")}>
        <SheetHeader className="border-b"><SheetTitle>{title}</SheetTitle><SheetDescription>{description}</SheetDescription></SheetHeader>
        <RecordForm {...form} layout="sheet" onCancel={onClose} onSubmit={async (v) => { await onSubmit(v); onClose(); }} />
      </SheetContent>
    </Sheet>
  );
}
