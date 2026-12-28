"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { toast } from "sonner";
import type { z } from "zod";
import { CommonDataGrid } from "@/components/data-grid/common-data-grid";
import type { GridColumn, GridRow, RowAction } from "@/components/data-grid/types";
import { ConfirmDialog } from "@/components/feedback/confirm-dialog";
import { FormSkeleton } from "@/components/feedback/loaders";
import { ErrorState } from "@/components/feedback/states";
import { RecordForm, type FormField, type Values } from "@/components/forms/record-form";
import { PageHeader } from "@/components/layout/page";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { api } from "@/lib/api";
import { useSession } from "@/lib/session";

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
function ResourceSheet<R extends GridRow>({ resource, id, onClose }: { resource: Resource<R>; id: string | "new"; onClose: () => void }) {
  const isNew = id === "new";
  const record = useQuery({ queryKey: ["record", resource.endpoint, id], queryFn: () => api.get<Values>(`${resource.endpoint}/${id}`), enabled: !isNew, staleTime: 0, gcTime: 0 });
  const client = useQueryClient();
  const save = async (values: Values) => {
    await (isNew ? api.post(resource.endpoint, values) : api.patch(`${resource.endpoint}/${id}`, values));
    toast.success(isNew ? `${resource.singular} added` : "Changes saved");
    await Promise.all([client.invalidateQueries({ queryKey: ["grid"] }), client.invalidateQueries({ queryKey: ["onboarding"] })]);
    onClose();
  };
  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="gap-0 data-[side=right]:w-full data-[side=right]:sm:max-w-md">
        <SheetHeader className="border-b"><SheetTitle>{isNew ? "Add" : "Edit"} {resource.singular.toLowerCase()}</SheetTitle><SheetDescription>{resource.description}</SheetDescription></SheetHeader>
        {record.error ? <ErrorState error={record.error} onRetry={() => void record.refetch()} /> : isNew || record.data ? <RecordForm layout="sheet" groups={[{ fields: resource.fields }]} schema={resource.schema} defaults={resource.defaults} record={record.data} submitLabel={isNew ? `Add ${resource.singular.toLowerCase()}` : "Save changes"} onCancel={onClose} onSubmit={save} /> : <div className="p-4"><FormSkeleton /></div>}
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
