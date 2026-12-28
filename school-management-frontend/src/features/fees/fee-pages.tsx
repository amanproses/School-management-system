"use client";
import { useQuery } from "@tanstack/react-query";
import { FileStack, Plus } from "lucide-react";
import { useMemo, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import { CommonDataGrid } from "@/components/data-grid/common-data-grid";
import type { GridConfig, GridRow } from "@/components/data-grid/types";
import { FormSkeleton } from "@/components/feedback/loaders";
import { EmptyState, ErrorState, StatusBadge } from "@/components/feedback/states";
import { LookupField } from "@/components/forms/lookup-field";
import { FormSheet, formSchema } from "@/components/forms/record-form";
import { PageHeader } from "@/components/layout/page";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { asOptions, sessionField, studentLookup } from "@/features/records/people-fields";
import { ResourcePage, type Resource } from "@/features/resources/resource-page";
import { amountText, choice, optionalText, requiredDate, requiredText } from "@/features/resources/schemas";
import { api } from "@/lib/api";
import { useSession } from "@/lib/session";
import { InvoiceSheet, PaymentSheet } from "./sheets";
import { invoiceStatuses, methods, useFeeRefresh } from "./shared";
import { StudentAccount } from "./student-account";

export function CollectPage() {
  const { control } = useForm({ defaultValues: { studentId: "" } });
  const studentId = useWatch({ control, name: "studentId" });
  const student = useQuery({ queryKey: ["fee-account", studentId, "name"], enabled: Boolean(studentId), queryFn: () => api.get<{ student: { fullName: string; admissionNumber: string } }>(`/fees/students/${studentId}`) });
  const name = student.data ? `${student.data.student.fullName}, ${student.data.student.admissionNumber}` : undefined;
  return (
    <>
      <PageHeader title="Collect fees" description="Find the student, choose the invoices and record the payment" />
      <div className="mb-4 max-w-md"><LookupField control={control} name="studentId" label="Student" lookup={studentLookup} required hint="Search by name or admission number" /></div>
      {studentId ? <StudentAccount key={studentId} studentId={studentId} title={name} /> : <EmptyState title="Choose a student" description="Their invoices and payments are shown here." />}
    </>
  );
}
function PortalFees() {
  const { data, error, refetch } = useQuery({ queryKey: ["grid", "/students", "own"], queryFn: async () => (await api.page<{ id: string; fullName: string }>("/students?pageSize=100")).rows });
  if (error) return <ErrorState error={error} onRetry={() => void refetch()} />;
  if (!data) return <FormSkeleton rows={4} />;
  if (!data.length) return <EmptyState title="No student is linked to your account" description="Ask the school office to link your child." />;
  return data.length === 1 ? <StudentAccount studentId={data[0]!.id} title={data[0]!.fullName} /> : <Tabs defaultValue={data[0]!.id}><TabsList className="max-w-full justify-start overflow-x-auto">{data.map((s) => <TabsTrigger key={s.id} value={s.id}>{s.fullName}</TabsTrigger>)}</TabsList>{data.map((s) => <TabsContent key={s.id} value={s.id}><StudentAccount studentId={s.id} title={s.fullName} /></TabsContent>)}</Tabs>;
}
const generateSchema = formSchema(z.object({ structureId: choice("a fee structure") }));
const chargeSchema = formSchema(z.object({ studentId: choice("a student"), title: requiredText("a title", 160), categoryId: choice("a category"), amount: amountText, dueOn: requiredDate }));
export function InvoicesPage() {
  const { can, user } = useSession();
  const refresh = useFeeRefresh();
  const [open, setOpen] = useState<string>();
  const config = useMemo<GridConfig<GridRow>>(() => ({
    module: "invoices", title: "Fee invoices", endpoint: "/fees/invoices", defaultSort: "dueOn:asc,invoiceNumber:asc", onRowOpen: (r) => setOpen(r.id), empty: { title: "No invoices yet", description: "Create them for a class from its fee structure." },
    columns: [
      { key: "invoiceNumber", header: "Invoice", type: "text", width: 120, pinned: "start" }, { key: "fullName", header: "Student", type: "text", width: 200 }, { key: "className", header: "Class", type: "text", width: 110 }, { key: "title", header: "For", type: "text", width: 190 }, { key: "dueOn", header: "Due", type: "date", width: 120 }, { key: "status", header: "Status", type: "enum", width: 130, options: invoiceStatuses, render: (r) => <StatusBadge status={String(r.status)} /> },
      { key: "total", header: "Total", type: "money", width: 130 }, { key: "balance", header: "Balance", type: "money", width: 130 }, { key: "paid", header: "Paid", type: "money", width: 130, hidden: true }, { key: "discount", header: "Discount", type: "money", width: 120, hidden: true }, { key: "admissionNumber", header: "Admission no.", type: "text", width: 130, hidden: true }, { key: "issuedOn", header: "Issued", type: "date", width: 120, hidden: true }, { key: "sessionName", header: "Session", type: "text", width: 110, hidden: true },
    ],
  }), []);
  const close = () => setOpen(undefined);
  if (user.userType !== "staff") return <><PageHeader title="Fees" description="What is due and what was paid" /><PortalFees /></>;
  return (
    <>
      <PageHeader title="Fees and invoices" description="Every amount billed to students" actions={can("fee.create") && <><Button size="sm" variant="outline" onClick={() => setOpen("charge")}><Plus /> Add charge</Button><Button size="sm" onClick={() => setOpen("generate")}><FileStack /> Create invoices</Button></>} />
      <CommonDataGrid config={config} />
      {open === "generate" ? <FormSheet title="Create invoices" description="Creates one invoice for each student and installment. Students who already have them are skipped." groups={[{ fields: [{ name: "structureId", label: "Fee structure", required: true, source: { endpoint: "/fee-setup/structures", label: (r) => `${String(r.className)}, ${String(r.name)} (${String(r.sessionName)})` } }] }]} schema={generateSchema} submitLabel="Create invoices" onClose={close} onSubmit={async (v) => { const { created, skipped } = await api.post<{ created: number; skipped: number }>("/fees/invoices/generate", v); if (created) toast.success(`${created} invoices created${skipped ? `, ${skipped} already there` : ""}`); else toast.info("Every student already has these invoices"); await refresh(); }} />
        : open === "charge" ? <FormSheet title="Add charge" description="A single invoice for one student, for example for a trip." groups={[{ fields: [{ name: "studentId", label: "Student", lookup: studentLookup, required: true }, { name: "title", label: "For", required: true }, { name: "categoryId", label: "Fee category", required: true, source: { endpoint: "/fee-setup/categories" } }, { name: "amount", label: "Amount", required: true }, { name: "dueOn", label: "Due", kind: "date", required: true }] }]} schema={chargeSchema} submitLabel="Add charge" onClose={close} onSubmit={async ({ categoryId, amount, ...v }) => { await api.post("/fees/invoices", { ...v, items: [{ categoryId, amount }] }); toast.success("Charge added"); await refresh(); }} />
          : open && <InvoiceSheet id={open} onClose={close} />}
    </>
  );
}
export function PaymentsPage() {
  const { can } = useSession();
  const [open, setOpen] = useState<string>();
  const config = useMemo<GridConfig<GridRow>>(() => ({
    module: "payments", title: "Payments", endpoint: "/fees/payments", defaultSort: "paidOn:desc,receiptNumber:desc", onRowOpen: (r) => setOpen(r.id), empty: { title: "No payments yet" },
    columns: [{ key: "receiptNumber", header: "Receipt", type: "text", width: 120, pinned: "start" }, { key: "fullName", header: "Student", type: "text", width: 210 }, { key: "paidOn", header: "Date", type: "date", width: 130 }, { key: "amount", header: "Amount", type: "money", width: 140 }, { key: "method", header: "Method", type: "enum", width: 140, options: methods }, { key: "reference", header: "Reference", type: "text", width: 180 }, { key: "refunded", header: "Refunded", type: "money", width: 130 }, { key: "unallocated", header: "Advance", type: "money", width: 130, hidden: true }, { key: "admissionNumber", header: "Admission no.", type: "text", width: 130, hidden: true }],
  }), []);
  const refunds = useMemo<GridConfig<GridRow>>(() => ({
    module: "refunds", title: "Refunds", endpoint: "/fees/refunds", defaultSort: "createdAt:desc", empty: { title: "No refunds" },
    columns: [{ key: "receiptNumber", header: "Receipt", type: "text", width: 120 }, { key: "fullName", header: "Student", type: "text", width: 210 }, { key: "amount", header: "Amount", type: "money", width: 140 }, { key: "status", header: "Status", type: "enum", width: 120, options: asOptions(["pending", "processed", "failed"]), render: (r) => <StatusBadge status={String(r.status)} /> }, { key: "reason", header: "Reason", type: "text", width: 260 }, { key: "createdAt", header: "Date", type: "datetime", width: 180 }],
  }), []);
  return <><PageHeader title="Payments" description="Money received, with its receipts" />{can("fee.refund") ? <Tabs defaultValue="payments"><TabsList><TabsTrigger value="payments">Payments</TabsTrigger><TabsTrigger value="refunds">Refunds</TabsTrigger></TabsList><TabsContent value="payments"><CommonDataGrid config={config} /></TabsContent><TabsContent value="refunds"><CommonDataGrid config={refunds} embedded /></TabsContent></Tabs> : <CommonDataGrid config={config} />}{open && <PaymentSheet id={open} onClose={() => setOpen(undefined)} />}</>;
}
const kinds = [{ value: "percent", label: "Percentage" }, { value: "amount", label: "Fixed amount per invoice" }];
const discounts: Resource<GridRow> = {
  key: "fee-discounts", title: "Discounts", singular: "Discount", description: "Taken off every invoice created for the student from now on", endpoint: "/fees/discounts", manage: "fee.discount", defaultSort: "fullName:asc", emptyHint: "For example 10% for brothers and sisters.",
  columns: [{ key: "fullName", header: "Student", type: "text", width: 210, pinned: "start" }, { key: "name", header: "Discount", type: "text", width: 180 }, { key: "value", header: "Value", type: "number", width: 110, render: (r) => (r.kind === "percent" ? `${Number(r.value)}%` : String(r.value)) }, { key: "kind", header: "Kind", type: "enum", width: 190, options: kinds }, { key: "sessionName", header: "Session", type: "text", width: 110 }, { key: "isActive", header: "Status", type: "boolean", width: 110, render: (r) => <StatusBadge status={r.isActive ? "active" : "inactive"} /> }, { key: "reason", header: "Reason", type: "text", width: 220, hidden: true }],
  fields: [{ name: "studentId", label: "Student", lookup: studentLookup, chosenFrom: "fullName", required: true, createOnly: true }, { ...sessionField, createOnly: true }, { name: "name", label: "Name", required: true }, { name: "kind", label: "Kind", kind: "select", options: kinds, required: true }, { name: "value", label: "Value", required: true, hint: "10 for 10%, or an amount such as 500.00" }, { name: "reason", label: "Reason" }, { name: "isActive", label: "Active", kind: "switch" }],
  schema: formSchema(z.object({ studentId: choice("a student"), sessionId: choice("a session"), name: requiredText("a name"), kind: choice("a kind"), value: amountText, reason: optionalText(500), isActive: z.boolean() }).refine((v) => v.kind !== "percent" || Number(v.value) <= 100, { path: ["value"], message: "Not more than 100" })), defaults: { kind: "percent", isActive: true },
};
export const DiscountsPage = () => <ResourcePage resource={discounts} />;
