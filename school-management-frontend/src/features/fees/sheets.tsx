"use client";
import { useQuery } from "@tanstack/react-query";
import { FileText } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { z } from "zod";
import { FormSkeleton } from "@/components/feedback/loaders";
import { ErrorState, StatusBadge } from "@/components/feedback/states";
import { FormSheet, formSchema } from "@/components/forms/record-form";
import { Button, buttonVariants } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Facts } from "@/features/records/panels";
import { amountText, optionalText, requiredDate, requiredText, toPaise } from "@/features/resources/schemas";
import { api } from "@/lib/api";
import { formatDate, humanize, localToday } from "@/lib/format";
import { useSession } from "@/lib/session";
import { methods, receiptUrl, useFeeRefresh, useMoney, type Invoice, type Payment } from "./shared";

interface InvoiceDetail extends Invoice { discountReason: string | null; closedReason: string | null; student: { fullName: string; admissionNumber: string }; class: { name: string }; session: { name: string }; items: { id: string; description: string; amount: string }[]; allocations: { id: string; amount: string; refunded: string; payment: { id: string; receiptNumber: string; paidOn: string; method: string } }[] }
interface PaymentDetail extends Payment { student: { fullName: string; admissionNumber: string }; receiver: { name: string } | null; allocations: { id: string; amount: string; invoice: { invoiceNumber: string; title: string } }[]; refunds: { id: string; amount: string; reason: string; status: string; createdAt: string }[] }
const reasonSchema = formSchema(z.object({ reason: requiredText("a reason", 500).min(3, "Give a reason") }));
const discountSchema = formSchema(z.object({ amount: z.union([z.literal("0"), amountText]), reason: requiredText("a reason", 500).min(3, "Give a reason") }));
const reasonField = { name: "reason", label: "Reason", kind: "multiline", required: true } as const;
const Lines = ({ rows }: { rows: { key: string; label: React.ReactNode; value: string; strong?: boolean }[] }) => <ul className="px-4 text-sm">{rows.map((r) => <li key={r.key} className={r.strong ? "flex justify-between gap-4 border-t py-2 font-semibold" : "flex justify-between gap-4 py-1.5"}><span className="min-w-0">{r.label}</span><span className="tabular-nums">{r.value}</span></li>)}</ul>;

export function InvoiceSheet({ id, onClose }: { id: string; onClose: () => void }) {
  const money = useMoney();
  const { can } = useSession();
  const refresh = useFeeRefresh();
  const [open, setOpen] = useState<"discount" | "waive" | "cancel">();
  const { data: v, error, refetch } = useQuery({ queryKey: ["invoice", id], queryFn: () => api.get<InvoiceDetail>(`/fees/invoices/${id}`), staleTime: 0 });
  const act = async (action: string, body: object, message: string) => { await api.post(`/fees/invoices/${id}/${action}`, body); toast.success(message); await refresh(); };
  const live = v && v.status !== "cancelled";
  const close = () => setOpen(undefined);
  return (
    <>
      <Sheet open onOpenChange={(o) => !o && onClose()}>
        <SheetContent className="gap-0 data-[side=right]:w-full data-[side=right]:sm:max-w-md">
          <SheetHeader className="border-b"><SheetTitle className="flex items-center gap-2">{v?.invoiceNumber ?? "Invoice"}{v && <StatusBadge status={v.status} />}</SheetTitle><SheetDescription>{v ? `${v.student.fullName}, ${v.student.admissionNumber}` : "Loading details"}</SheetDescription></SheetHeader>
          {error ? <ErrorState error={error} onRetry={() => void refetch()} /> : !v ? <div className="p-4"><FormSkeleton rows={5} /></div> : (
            <div className="space-y-3 overflow-y-auto pb-4 [&_dl]:sm:grid-cols-1">
              <Facts items={[["For", v.title], ["Class", `${v.class.name}, ${v.session.name}`], ["Issued", formatDate(v.issuedOn)], ["Due", formatDate(v.dueOn)], ["Reason for discount", v.discountReason], ["Note", v.closedReason]]} />
              <Lines rows={[...v.items.map((i) => ({ key: i.id, label: i.description, value: money(i.amount) })), ...(Number(v.discount) ? [{ key: "d", label: "Discount", value: `− ${money(v.discount)}` }] : []), { key: "t", label: "Total", value: money(v.total), strong: true }, ...(Number(v.paid) ? [{ key: "p", label: "Paid", value: money(v.paid) }] : []), ...(live && Number(v.waived) ? [{ key: "w", label: "Waived", value: money(v.waived) }] : []), { key: "b", label: "Balance", value: money(v.balance), strong: true }]} />
              {v.allocations.length > 0 && <><h3 className="border-t px-4 pt-3 text-sm font-semibold">Payments</h3><Lines rows={v.allocations.map((a) => ({ key: a.id, label: <a href={receiptUrl(a.payment.id)} target="_blank" rel="noreferrer" className="font-medium text-primary hover:underline">{a.payment.receiptNumber}, {formatDate(a.payment.paidOn)}</a>, value: `${money(a.amount)}${Number(a.refunded) ? ` (${money(a.refunded)} refunded)` : ""}` }))} /></>}
              {live && <div className="flex flex-wrap gap-2 border-t p-4">{can("fee.discount") && <Button size="sm" variant="outline" onClick={() => setOpen("discount")}>Change discount</Button>}{can("fee.waive") && Number(v.balance) > 0 && <Button size="sm" variant="outline" onClick={() => setOpen("waive")}>Waive balance</Button>}{can("fee.waive") && !Number(v.paid) && <Button size="sm" variant="destructive" onClick={() => setOpen("cancel")}>Cancel invoice</Button>}</div>}
            </div>
          )}
        </SheetContent>
      </Sheet>
      {v && open === "discount" && <FormSheet title="Change discount" description={`${v.invoiceNumber}, ${money(v.subtotal)} before discount`} groups={[{ fields: [{ name: "amount", label: "Discount amount", required: true, hint: "Replaces the present discount. Enter 0 to remove it." }, reasonField] }]} schema={discountSchema} defaults={{ amount: Number(v.discount) ? v.discount : "" }} submitLabel="Save discount" onClose={close} onSubmit={(b) => act("discount", b, "Discount saved")} />}
      {v && open === "waive" && <FormSheet destructive title="Waive balance" description={`${money(v.balance)} will no longer be owed on ${v.invoiceNumber}.`} groups={[{ fields: [reasonField] }]} schema={reasonSchema} submitLabel="Waive balance" onClose={close} onSubmit={(b) => act("waive", b, "Balance waived")} />}
      {v && open === "cancel" && <FormSheet destructive title="Cancel invoice" description={`${v.invoiceNumber} stays on record as cancelled.`} groups={[{ fields: [reasonField] }]} schema={reasonSchema} submitLabel="Cancel invoice" onClose={close} onSubmit={(b) => act("cancel", b, "Invoice cancelled")} />}
    </>
  );
}
export function PaymentSheet({ id, onClose }: { id: string; onClose: () => void }) {
  const money = useMoney();
  const { can } = useSession();
  const refresh = useFeeRefresh();
  const [key, setKey] = useState<string>();
  const { data: p, error, refetch } = useQuery({ queryKey: ["payment", id], queryFn: () => api.get<PaymentDetail>(`/fees/payments/${id}`), staleTime: 0 });
  const left = p ? toPaise(p.amount) - toPaise(p.refunded) : 0;
  const schema = useMemo(() => formSchema(z.object({ amount: amountText.refine((a) => toPaise(a) <= left, "More than can be refunded"), reason: requiredText("a reason", 500).min(3, "Give a reason"), reference: optionalText(100) })), [left]);
  const check = async (refundId: string) => { const { status } = await api.post<{ status: string }>(`/fees/refunds/${refundId}/check`); toast.info(status === "pending" ? "Razorpay has not finished this refund yet" : `Refund ${status}`); await refresh(); };
  return (
    <>
      <Sheet open onOpenChange={(o) => !o && onClose()}>
        <SheetContent className="gap-0 data-[side=right]:w-full data-[side=right]:sm:max-w-md">
          <SheetHeader className="border-b"><SheetTitle>{p?.receiptNumber ?? "Payment"}</SheetTitle><SheetDescription>{p ? `${p.student.fullName}, ${p.student.admissionNumber}` : "Loading details"}</SheetDescription></SheetHeader>
          {error ? <ErrorState error={error} onRetry={() => void refetch()} /> : !p ? <div className="p-4"><FormSkeleton rows={5} /></div> : (
            <div className="space-y-3 overflow-y-auto pb-4 [&_dl]:sm:grid-cols-1">
              <Facts items={[["Amount", money(p.amount)], ["Refunded", Number(p.refunded) ? money(p.refunded) : null], ["Kept as advance", Number(p.unallocated) ? money(p.unallocated) : null], ["Date", formatDate(p.paidOn)], ["Method", humanize(p.method)], ["Reference", p.reference], ["Note", p.note], ["Received by", p.receiver?.name ?? (p.method === "razorpay" ? "Online" : null)]]} />
              <h3 className="border-t px-4 pt-3 text-sm font-semibold">Used for</h3><Lines rows={p.allocations.map((a) => ({ key: a.id, label: `${a.invoice.title} (${a.invoice.invoiceNumber})`, value: money(a.amount) }))} />
              {p.refunds.length > 0 && <><h3 className="border-t px-4 pt-3 text-sm font-semibold">Refunds</h3><ul className="px-4 text-sm">{p.refunds.map((f) => <li key={f.id} className="flex items-center justify-between gap-3 py-1.5"><span className="min-w-0">{f.reason}</span><span className="flex items-center gap-2 tabular-nums">{money(f.amount)}<StatusBadge status={f.status} />{f.status === "pending" && can("fee.refund") && <Button size="sm" variant="ghost" onClick={() => void check(f.id)}>Check</Button>}</span></li>)}</ul></>}
              <div className="flex gap-2 border-t p-4"><a href={receiptUrl(p.id)} target="_blank" rel="noreferrer" className={buttonVariants({ size: "sm", variant: "outline" })}><FileText /> Open receipt</a>{can("fee.refund") && left > 0 && <Button size="sm" variant="destructive" onClick={() => setKey(crypto.randomUUID())}>Refund</Button>}</div>
            </div>
          )}
        </SheetContent>
      </Sheet>
      {p && key && <FormSheet destructive title="Refund payment" description={`${p.receiptNumber}. ${p.method === "razorpay" ? "Razorpay returns the money to the payer." : "Record this after you have returned the money."} The invoices are owed again unless you waive them.`} groups={[{ fields: [{ name: "amount", label: "Amount", required: true }, { name: "reference", label: "Reference", hint: "Transaction or voucher number" }, reasonField] }]} schema={schema} defaults={{ amount: (left / 100).toFixed(2) }} submitLabel="Refund" onClose={() => setKey(undefined)}
        onSubmit={async (b) => { const { status } = await api.post<{ status: string }>(`/fees/payments/${id}/refund`, b, { "Idempotency-Key": key }); toast.success(status === "pending" ? "Refund sent. Razorpay is still working on it." : "Refund recorded"); await refresh(); }} />}
    </>
  );
}
export function CollectSheet({ studentId, name, invoices, onClose }: { studentId: string; name: string; invoices: Invoice[]; onClose: () => void }) {
  const money = useMoney();
  const refresh = useFeeRefresh();
  // One key for the life of this form, so a double click or a retry after a lost answer is counted once.
  const [key] = useState(() => crypto.randomUUID());
  const owed = invoices.reduce((n, i) => n + toPaise(i.balance), 0);
  const schema = useMemo(() => formSchema(z.object({ amount: amountText.refine((a) => toPaise(a) <= owed, "More than is owed"), method: z.string().min(1, "Choose a method"), paidOn: requiredDate.refine((d) => d <= localToday(), "Must not be in the future"), reference: optionalText(100), note: optionalText(255) }).refine((v) => v.method === "cash" || v.reference, { path: ["reference"], message: "Enter the cheque or transaction number" })), [owed]);
  return <FormSheet title="Collect payment" description={`${name}. ${money(owed / 100)} owed on ${invoices.length} invoice${invoices.length === 1 ? "" : "s"}. The oldest is paid first.`} groups={[{ fields: [{ name: "amount", label: "Amount", required: true }, { name: "method", label: "Method", kind: "select", options: methods.filter((m) => m.value !== "razorpay"), required: true }, { name: "reference", label: "Cheque or transaction number", required: true, showIf: (v) => v.method !== "cash" }, { name: "paidOn", label: "Date", kind: "date", required: true }, { name: "note", label: "Note" }] }]} schema={schema} defaults={{ amount: (owed / 100).toFixed(2), method: "cash", paidOn: localToday() }} submitLabel="Collect payment" onClose={onClose}
    onSubmit={async (v) => {
      const res = await api.post<{ id: string; receiptNumber: string }>("/fees/payments", { ...v, studentId, invoiceIds: invoices.map((i) => i.id) }, { "Idempotency-Key": key });
      toast.success(`Receipt ${res.receiptNumber} created`, { action: { label: "Open receipt", onClick: () => window.open(receiptUrl(res.id), "_blank", "noopener") } });
      await refresh();
    }} />;
}
