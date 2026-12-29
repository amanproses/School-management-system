"use client";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ChevronsUpDown, Plus, X } from "lucide-react";
import { useDeferredValue, useId, useState } from "react";
import { Controller, type Control, type FieldPath, type FieldValues } from "react-hook-form";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { api, messageOf } from "@/lib/api";
import { FieldShell } from "./fields";

export interface Lookup { endpoint: string; label: (row: Record<string, unknown>) => string; detail?: (row: Record<string, unknown>) => string }
// eslint-disable-next-line @typescript-eslint/no-explicit-any
interface Props<T extends FieldValues> { control: Control<T, any, any>; name: FieldPath<T>; label: string; hint?: string; required?: boolean; className?: string; lookup: Lookup; initialLabel?: string; disabled?: boolean }
/** Picks one record from a list that may be too long for a menu. The search runs on the server. */
export function LookupField<T extends FieldValues>({ control, name, label, hint, required, className, lookup, initialLabel, disabled }: Props<T>) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [chosen, setChosen] = useState(initialLabel);
  const search = useDeferredValue(text.trim());
  const separator = lookup.endpoint.includes("?") ? "&" : "?";
  const { data, error, isFetching } = useQuery({
    queryKey: ["lookup", lookup.endpoint, search], enabled: open, placeholderData: keepPreviousData,
    queryFn: async () => (await api.page<Record<string, unknown> & { id: string }>(`${lookup.endpoint}${separator}pageSize=20&search=${encodeURIComponent(search)}`)).rows,
  });
  return (
    <Controller control={control} name={name} render={({ field, fieldState }) => (
      <FieldShell {...{ id, label, hint, required, className }} error={fieldState.error?.message}>
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger render={<Button id={id} ref={field.ref} type="button" variant="outline" role="combobox" disabled={disabled} aria-expanded={open} aria-invalid={fieldState.invalid || undefined} className="w-full justify-between font-normal" />}>
            <span className={field.value ? "truncate" : "truncate text-muted-foreground"}>{field.value ? (chosen ?? "Selected") : "Search and select"}</span><ChevronsUpDown className="text-muted-foreground" />
          </PopoverTrigger>
          <PopoverContent align="start" className="w-80 max-w-[calc(100vw-2rem)] p-0">
            <Command shouldFilter={false}>
              <CommandInput aria-label={`Search ${label.toLowerCase()}`} placeholder="Type to search" value={text} onValueChange={setText} />
              <CommandList>
                <CommandEmpty>{error ? messageOf(error) : isFetching ? "Searching" : "No matches"}</CommandEmpty>
                {!required && field.value && !text && <CommandItem value="none" className="text-muted-foreground" onSelect={() => { field.onChange(""); setChosen(undefined); setOpen(false); }}>Clear selection</CommandItem>}
                {data?.map((row) => (
                  <CommandItem key={row.id} value={row.id} onSelect={() => { field.onChange(row.id); setChosen(lookup.label(row)); setOpen(false); }}>
                    <span className="min-w-0"><span className="block truncate">{lookup.label(row)}</span>{lookup.detail && <span className="block truncate text-xs text-muted-foreground">{lookup.detail(row)}</span>}</span>
                  </CommandItem>
                ))}
              </CommandList>
            </Command>
          </PopoverContent>
        </Popover>
      </FieldShell>
    )} />
  );
}

/** Picks any number of records. The value keeps the names, so they can be shown without another request. */
export function MultiLookupField<T extends FieldValues>({ control, name, label, hint, required, className, lookup }: Omit<Props<T>, "initialLabel" | "disabled">) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const search = useDeferredValue(text.trim());
  const { data, error, isFetching } = useQuery({
    queryKey: ["lookup", lookup.endpoint, search], enabled: open, placeholderData: keepPreviousData,
    queryFn: async () => (await api.page<Record<string, unknown> & { id: string }>(`${lookup.endpoint}${lookup.endpoint.includes("?") ? "&" : "?"}pageSize=20&search=${encodeURIComponent(search)}`)).rows,
  });
  return (
    <Controller control={control} name={name} render={({ field, fieldState }) => {
      const chosen = (field.value ?? []) as { value: string; label: string }[];
      return (
        <FieldShell {...{ id, label, hint, required, className }} error={fieldState.error?.message}>
          {chosen.length > 0 && <ul className="mb-1.5 flex flex-wrap gap-1.5">{chosen.map((c) => <li key={c.value} className="inline-flex items-center gap-1 rounded-full border bg-muted/60 py-0.5 pr-1 pl-2.5 text-xs">{c.label}<button type="button" aria-label={`Remove ${c.label}`} onClick={() => field.onChange(chosen.filter((x) => x.value !== c.value))} className="rounded-full p-0.5 text-muted-foreground outline-none hover:bg-border hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"><X className="size-3" /></button></li>)}</ul>}
          <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger render={<Button id={id} ref={field.ref} type="button" variant="outline" size="sm" aria-invalid={fieldState.invalid || undefined} className="w-fit" />}><Plus /> Add</PopoverTrigger>
            <PopoverContent align="start" className="w-80 max-w-[calc(100vw-2rem)] p-0">
              <Command shouldFilter={false}>
                <CommandInput aria-label={`Search ${label.toLowerCase()}`} placeholder="Type to search" value={text} onValueChange={setText} />
                <CommandList>
                  <CommandEmpty>{error ? messageOf(error) : isFetching ? "Searching" : "No matches"}</CommandEmpty>
                  {data?.filter((row) => !chosen.some((c) => c.value === row.id)).map((row) => (
                    <CommandItem key={row.id} value={row.id} onSelect={() => field.onChange([...chosen, { value: row.id, label: lookup.label(row) }])}>
                      <span className="min-w-0"><span className="block truncate">{lookup.label(row)}</span>{lookup.detail && <span className="block truncate text-xs text-muted-foreground">{lookup.detail(row)}</span>}</span>
                    </CommandItem>
                  ))}
                </CommandList>
              </Command>
            </PopoverContent>
          </Popover>
        </FieldShell>
      );
    }} />
  );
}
