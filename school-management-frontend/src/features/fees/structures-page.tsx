"use client";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { useFieldArray, useForm, useWatch, type Resolver } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import { CommonDataGrid } from "@/components/data-grid/common-data-grid";
import type { GridConfig, GridRow } from "@/components/data-grid/types";
import { ConfirmDialog } from "@/components/feedback/confirm-dialog";
import { FormSkeleton, LoadingButton } from "@/components/feedback/loaders";
import { ErrorState, StatusBadge } from "@/components/feedback/states";
import { FormLimits, SelectField, showFormError, SwitchField, TextField } from "@/components/forms/fields";
import { PageHeader } from "@/components/layout/page";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useOptions } from "@/components/forms/record-form";
import { amountText, choice, fromPaise, requiredDate, requiredText, toPaise } from "@/features/resources/schemas";
import { api } from "@/lib/api";
import { formatMoney } from "@/lib/format";
import { useSession } from "@/lib/session";

const total = (rows: { amount?: string }[] | undefined) => (rows ?? []).reduce((n, r) => n + toPaise(r.amount ?? ""), 0);
export const structureSchema = z.object({
  sessionId: choice("a session"), classId: choice("a class"), name: requiredText("a name"), isActive: z.boolean(),
  items: z.array(z.object({ categoryId: choice("a category"), amount: amountText })).min(1, "Add at least one fee").max(30, "Use at most 30 fees"),
  installments: z.array(z.object({ name: requiredText("a name", 60), dueOn: requiredDate, amount: amountText })).min(1, "Add at least one installment").max(24, "Use at most 24 installments"),
}).refine((v) => total(v.items) === total(v.installments), { path: ["installments"], message: "Installments must add up to the total fees" });
type StructureForm = z.infer<typeof structureSchema>;
interface Detail extends StructureForm { id: string }

function StructureEditor({ record, onClose }: { record?: Detail; onClose: () => void }) {
  const client = useQueryClient();
  const { school } = useSession();
  const [sessions, classes, categories] = [useOptions({ endpoint: "/academics/sessions" }), useOptions({ endpoint: "/academics/classes" }), useOptions({ endpoint: "/fee-setup/categories" })];
  const { control, handleSubmit, setError, setValue, formState } = useForm<StructureForm>({
    mode: "onTouched", resolver: zodResolver(structureSchema) as Resolver<StructureForm>,
    defaultValues: record ? { ...record, items: record.items.map(({ categoryId, amount }) => ({ categoryId, amount })), installments: record.installments.map(({ name, dueOn, amount }) => ({ name, dueOn, amount })) }
      : { sessionId: "", classId: "", name: "Annual fees", isActive: true, items: [{ categoryId: "", amount: "" }], installments: [{ name: "Term 1", dueOn: "", amount: "" }] },
  });
  const items = useFieldArray({ control, name: "items" });
  const installments = useFieldArray({ control, name: "installments" });
  const values = useWatch({ control });
  const [fees, due] = [total(values.items), total(values.installments)];
  const money = (p: number) => formatMoney(fromPaise(p), school?.currency, school?.locale);
  /** Any paise that do not divide evenly go on the first installment, so the sum is always exact. */
  const split = () => {
    const n = installments.fields.length;
    const each = Math.floor(fees / n);
    installments.fields.forEach((_, i) => setValue(`installments.${i}.amount`, fromPaise(i === 0 ? fees - each * (n - 1) : each), { shouldValidate: true }));
  };
  const submit = handleSubmit(async (v) => {
    try {
      await (record ? api.put(`/fee-setup/structures/${record.id}`, v) : api.post("/fee-setup/structures", v));
      toast.success(record ? "Changes saved" : "Fee structure added");
      await Promise.all([client.invalidateQueries({ queryKey: ["grid"] }), client.invalidateQueries({ queryKey: ["onboarding"] })]);
      onClose();
    } catch (error) {
      showFormError(error, setError, ["sessionId", "classId", "name", "items", "installments"]);
    }
  });
  const listError = (key: "items" | "installments") => { const e = formState.errors[key]; const message = e?.root?.message ?? e?.message; return message && <p role="alert" className="text-xs text-destructive">{message}</p>; };
  return (
    <FormLimits schema={structureSchema}><form onSubmit={(e) => void submit(e)} noValidate className="flex min-h-0 flex-1 flex-col">
      <div className="flex-1 space-y-5 overflow-y-auto p-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField control={control} name="sessionId" label="Session" required options={sessions.data ?? []} />
          <SelectField control={control} name="classId" label="Class" required options={classes.data ?? []} />
          <TextField control={control} name="name" label="Name" required className="sm:col-span-2" />
        </div>
        <section className="space-y-2">
          <div className="flex items-center justify-between"><h3 className="text-sm font-semibold">Fees</h3><span className="text-sm tabular-nums">{money(fees)}</span></div>
          {items.fields.map((f, i) => (
            <div key={f.id} className="flex items-start gap-2">
              <SelectField control={control} name={`items.${i}.categoryId`} label="Category" required className="flex-1" options={categories.data ?? []} placeholder={categories.data?.length === 0 ? "Add a category first" : "Select"} />
              <TextField control={control} name={`items.${i}.amount`} label="Amount" required className="w-36" />
              <Button type="button" variant="ghost" size="icon" className="mt-5.5" aria-label={`Remove fee ${i + 1}`} disabled={items.fields.length === 1} onClick={() => items.remove(i)}><Trash2 /></Button>
            </div>
          ))}
          {listError("items")}
          <Button type="button" variant="outline" size="sm" onClick={() => items.append({ categoryId: "", amount: "" })}><Plus /> Add fee</Button>
        </section>
        <section className="space-y-2">
          <div className="flex items-center justify-between"><h3 className="text-sm font-semibold">Installments</h3><span className={due === fees ? "text-sm tabular-nums" : "text-sm text-warning tabular-nums"}>{due === fees ? money(due) : `${money(Math.abs(fees - due))} ${due < fees ? "left to assign" : "too much"}`}</span></div>
          {installments.fields.map((f, i) => (
            <div key={f.id} className="flex flex-wrap items-start gap-2 sm:flex-nowrap">
              <TextField control={control} name={`installments.${i}.name`} label="Name" required className="min-w-28 flex-1" />
              <TextField control={control} name={`installments.${i}.dueOn`} label="Due on" required className="w-36" />
              <TextField control={control} name={`installments.${i}.amount`} label="Amount" required className="w-32" />
              <Button type="button" variant="ghost" size="icon" className="mt-5.5" aria-label={`Remove installment ${i + 1}`} disabled={installments.fields.length === 1} onClick={() => installments.remove(i)}><Trash2 /></Button>
            </div>
          ))}
          {listError("installments")}
          <div className="flex gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => installments.append({ name: `Term ${installments.fields.length + 1}`, dueOn: "", amount: "" })}><Plus /> Add installment</Button>
            <Button type="button" variant="ghost" size="sm" disabled={fees === 0} onClick={split}>Split evenly</Button>
          </div>
        </section>
        <SwitchField control={control} name="isActive" label="Active" hint="Only active structures can be used for new invoices." />
      </div>
      <SheetFooter className="flex-row justify-end border-t"><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><LoadingButton type="submit" loading={formState.isSubmitting}>{record ? "Save changes" : "Add fee structure"}</LoadingButton></SheetFooter>
    </form></FormLimits>
  );
}
function StructureSheet({ id, onClose }: { id: string; onClose: () => void }) {
  const isNew = id === "new";
  const record = useQuery({ queryKey: ["fee-structure", id], queryFn: () => api.get<Detail>(`/fee-setup/structures/${id}`), enabled: !isNew, staleTime: 0, gcTime: 0 });
  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="gap-0 data-[side=right]:w-full data-[side=right]:sm:max-w-xl">
        <SheetHeader className="border-b"><SheetTitle>{isNew ? "Add" : "Edit"} fee structure</SheetTitle><SheetDescription>What a class pays in a session, and when</SheetDescription></SheetHeader>
        {record.error ? <ErrorState error={record.error} onRetry={() => void record.refetch()} /> : isNew || record.data ? <StructureEditor record={record.data} onClose={onClose} /> : <div className="p-4"><FormSkeleton rows={6} /></div>}
      </SheetContent>
    </Sheet>
  );
}
export function FeeStructuresPage({ embedded }: { embedded?: boolean }) {
  const client = useQueryClient();
  const { can } = useSession();
  const [open, setOpen] = useState<string>();
  const [removing, setRemoving] = useState<GridRow>();
  const config = useMemo<GridConfig<GridRow>>(() => ({
    module: "fee-structures", title: "Fee structures", endpoint: "/fee-setup/structures", defaultSort: "sessionStart:desc,classOrder:asc", onRowOpen: can("fee.create") ? (r) => setOpen(r.id) : undefined,
    empty: { title: "No fee structures yet", description: "Add fee categories first, then set the fees for each class." },
    columns: [
      { key: "name", header: "Name", type: "text", width: 200, pinned: "start" }, { key: "className", header: "Class", type: "text", width: 150 }, { key: "sessionName", header: "Session", type: "text", width: 130 }, { key: "totalAmount", header: "Total", type: "money", width: 140 },
      { key: "isActive", header: "Status", type: "boolean", width: 110, render: (r) => <StatusBadge status={r.isActive ? "active" : "inactive"} /> },
    ],
    rowActions: [{ label: "Edit", icon: Pencil, permission: "fee.create", onSelect: (r) => setOpen(r.id) }, { label: "Delete", icon: Trash2, permission: "fee.create", destructive: true, onSelect: setRemoving }],
  }), [can]);
  const add = can("fee.create") && <Button size="sm" onClick={() => setOpen("new")}><Plus /> Add fee structure</Button>;
  return (
    <>
      {embedded ? <div className="mb-2 flex items-center justify-between"><h3 className="text-sm font-semibold">Fee structures</h3>{add}</div> : <PageHeader title="Fee structures" description="What each class pays, and when" actions={add} />}
      <CommonDataGrid config={config} embedded={embedded} />
      {open && <StructureSheet id={open} onClose={() => setOpen(undefined)} />}
      {removing && <ConfirmDialog open onOpenChange={(o) => !o && setRemoving(undefined)} destructive title={`Delete ${String(removing.name)}?`} description="This cannot be undone." confirmLabel="Delete" onConfirm={async () => { await api.delete(`/fee-setup/structures/${removing.id}`); toast.success("Fee structure deleted"); await client.invalidateQueries({ queryKey: ["grid"] }); }} />}
    </>
  );
}
