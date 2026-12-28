"use client";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { useForm, type Resolver } from "react-hook-form";
import { toast } from "sonner";
import type { z } from "zod";
import { CommonDataGrid } from "@/components/data-grid/common-data-grid";
import type { GridColumn, GridRow, RowAction } from "@/components/data-grid/types";
import { ConfirmDialog } from "@/components/feedback/confirm-dialog";
import { FormSkeleton, LoadingButton } from "@/components/feedback/loaders";
import { ErrorState } from "@/components/feedback/states";
import { SelectField, showFormError, SwitchField, TextField, type Option } from "@/components/forms/fields";
import { PageHeader } from "@/components/layout/page";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { api } from "@/lib/api";
import { useSession } from "@/lib/session";

type Values = Record<string, unknown>;
export interface FormField {
  name: string;
  label: string;
  kind?: "text" | "multiline" | "number" | "date" | "select" | "switch" | "email" | "tel";
  options?: Option[];
  /** Loads choices from a list endpoint */
  source?: { endpoint: string; label?: (row: GridRow) => string };
  required?: boolean;
  hint?: string;
  /** Set on create, then fixed */
  createOnly?: boolean;
}
export interface Resource<R extends GridRow> {
  key: string;
  title: string;
  singular: string;
  description: string;
  endpoint: string;
  manage: string;
  columns: GridColumn<R>[];
  defaultSort: string;
  fields: FormField[];
  schema: z.ZodType<Values, Values>;
  defaults: Values;
  canDelete?: boolean;
  emptyHint: string;
}
export function useOptions(source: FormField["source"]) {
  return useQuery({
    queryKey: ["grid", source?.endpoint, "options"], enabled: Boolean(source),
    queryFn: async () => (await api.page<GridRow & { name: string }>(`${source!.endpoint}?pageSize=100`)).rows.map((r) => ({ value: r.id, label: source!.label?.(r) ?? r.name })),
  });
}
function SourceSelect({ field, ...props }: { field: FormField } & Omit<Parameters<typeof SelectField>[0], "options">) {
  const { data, error } = useOptions(field.source);
  return <SelectField {...props} options={data ?? []} hint={error ? "The choices could not be loaded. Close and try again." : props.hint} placeholder={data?.length === 0 ? "Nothing to choose yet" : "Select"} />;
}
function ResourceForm<R extends GridRow>({ resource, row, onClose }: { resource: Resource<R>; row?: Values; onClose: () => void }) {
  const client = useQueryClient();
  const { control, handleSubmit, setError, formState } = useForm<Values, unknown, Values>({
    resolver: zodResolver(resource.schema as never) as unknown as Resolver<Values, unknown, Values>,
    defaultValues: Object.fromEntries(resource.fields.map((f) => [f.name, row?.[f.name] ?? resource.defaults[f.name] ?? (f.kind === "switch" ? false : "")])),
  });
  const submit = handleSubmit(async (values) => {
    try {
      const body = row ? Object.fromEntries(Object.entries(values).filter(([k]) => !resource.fields.find((f) => f.name === k)?.createOnly)) : values;
      await (row ? api.patch(`${resource.endpoint}/${String(row.id)}`, body) : api.post(resource.endpoint, body));
      toast.success(row ? "Changes saved" : `${resource.singular} added`);
      await Promise.all([client.invalidateQueries({ queryKey: ["grid"] }), client.invalidateQueries({ queryKey: ["onboarding"] })]);
      onClose();
    } catch (error) {
      showFormError(error, setError, resource.fields.map((f) => f.name));
    }
  });
  return (
    <form onSubmit={(e) => void submit(e)} noValidate className="flex min-h-0 flex-1 flex-col">
      <div className="flex-1 space-y-4 overflow-y-auto p-4">
        {resource.fields.map((f) => {
          const shared = { control, name: f.name, label: f.label, hint: f.hint, required: f.required };
          const fixed = Boolean(row && f.createOnly);
          if (f.source) return <SourceSelect key={f.name} field={f} {...shared} disabled={fixed} />;
          if (f.kind === "select") return <SelectField key={f.name} {...shared} options={f.options ?? []} disabled={fixed} />;
          if (f.kind === "switch") return <SwitchField key={f.name} {...shared} />;
          return <TextField key={f.name} {...shared} disabled={fixed} multiline={f.kind === "multiline"} type={f.kind === "multiline" ? undefined : (f.kind ?? "text")} />;
        })}
      </div>
      <SheetFooter className="flex-row justify-end border-t">
        <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
        <LoadingButton type="submit" loading={formState.isSubmitting}>{row ? "Save changes" : `Add ${resource.singular.toLowerCase()}`}</LoadingButton>
      </SheetFooter>
    </form>
  );
}
function ResourceSheet<R extends GridRow>({ resource, id, onClose }: { resource: Resource<R>; id: string | "new"; onClose: () => void }) {
  const isNew = id === "new";
  const record = useQuery({ queryKey: ["record", resource.endpoint, id], queryFn: () => api.get<Values>(`${resource.endpoint}/${id}`), enabled: !isNew, staleTime: 0, gcTime: 0 });
  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="gap-0 data-[side=right]:w-full data-[side=right]:sm:max-w-md">
        <SheetHeader className="border-b"><SheetTitle>{isNew ? "Add" : "Edit"} {resource.singular.toLowerCase()}</SheetTitle><SheetDescription>{resource.description}</SheetDescription></SheetHeader>
        {record.error ? <ErrorState error={record.error} onRetry={() => void record.refetch()} /> : isNew || record.data ? <ResourceForm resource={resource} row={record.data} onClose={onClose} /> : <div className="p-4"><FormSkeleton /></div>}
      </SheetContent>
    </Sheet>
  );
}
/** List, add, edit and delete for a simple record. `embedded` drops the page heading for use inside the setup wizard. */
export function ResourcePage<R extends GridRow>({ resource, extraActions, embedded, children }: { resource: Resource<R>; extraActions?: RowAction<R>[]; embedded?: boolean; children?: ReactNode }) {
  const client = useQueryClient();
  const { can } = useSession();
  const [open, setOpen] = useState<string>();
  const [removing, setRemoving] = useState<R>();
  const add = useMemo(() => can(resource.manage) ? <Button size="sm" onClick={() => setOpen("new")}><Plus /> Add {resource.singular.toLowerCase()}</Button> : null, [can, resource]);
  const config = useMemo(() => ({
    module: resource.key, title: resource.title, endpoint: resource.endpoint, columns: resource.columns, defaultSort: resource.defaultSort,
    onRowOpen: can(resource.manage) ? (r: R) => setOpen(r.id) : undefined,
    empty: { title: `No ${resource.title.toLowerCase()} yet`, description: resource.emptyHint },
    rowActions: [
      { label: "Edit", icon: Pencil, permission: resource.manage, onSelect: (r: R) => setOpen(r.id) },
      ...(extraActions ?? []),
      ...(resource.canDelete === false ? [] : [{ label: "Delete", icon: Trash2, permission: resource.manage, destructive: true, onSelect: setRemoving }]),
    ],
  }), [resource, extraActions, can]);
  return (
    <>
      {embedded ? <div className="mb-2 flex items-center justify-between"><h3 className="text-sm font-semibold">{resource.title}</h3>{add}</div> : <PageHeader title={resource.title} description={resource.description} actions={add} />}
      <CommonDataGrid config={config} embedded={embedded} />
      {open && <ResourceSheet resource={resource} id={open} onClose={() => setOpen(undefined)} />}
      {removing && <ConfirmDialog open onOpenChange={(o) => !o && setRemoving(undefined)} destructive title={`Delete ${String(removing.name ?? "this record")}?`} description="This cannot be undone. A record that is used elsewhere cannot be deleted." confirmLabel="Delete"
        onConfirm={async () => { await api.delete(`${resource.endpoint}/${removing.id}`); toast.success(`${resource.singular} deleted`); await Promise.all([client.invalidateQueries({ queryKey: ["grid"] }), client.invalidateQueries({ queryKey: ["onboarding"] })]); }} />}
      {children}
    </>
  );
}
