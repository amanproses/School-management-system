"use client";
import { useQuery } from "@tanstack/react-query";
import { FileText } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { z } from "zod";
import { FormSkeleton } from "@/components/feedback/loaders";
import { ErrorState, StatusBadge } from "@/components/feedback/states";
import { FormModal, formSchema } from "@/components/forms/record-form";
import { Button, buttonVariants } from "@/components/ui/button";
import { Modal, ModalBody, ModalClose, ModalFooter } from "@/components/ui/modal";
import { Meter, share } from "@/components/visual/figures";
import { Facts } from "@/features/records/panels";
import { amountOrZero, amountText, optionalText, reasonText, requiredDate, toPaise } from "@/features/resources/schemas";
import { api } from "@/lib/api";
import { formatDate, humanize, localToday } from "@/lib/format";
import { useSession } from "@/lib/session";
import { methods, receiptUrl, useFeeRefresh, useMoney, type Invoice, type Payment } from "./shared";

interface InvoiceDetail extends Invoice { discountReason: string | null; closedReason: string | null; student: { fullName: string; admissionNumber: string }; class: { name: string }; session: { name: string }; items: { id: string; description: string; amount: string }[]; allocations: { id: string; amount: string; refunded: string; payment: { id: string; receiptNumber: string; paidOn: string; method: string } }[] }
interface PaymentDetail extends Payment { student: { fullName: string; admissionNumber: string }; receiver: { name: string } | null; allocations: { id: string; amount: string; invoice: { invoiceNumber: string; title: string } }[]; refunds: { id: string; amount: string; reason: string; status: string; createdAt: string }[] }
const reasonSchema = formSchema(z.object({ reason: reasonText }));
const discountSchema = formSchema(z.object({ amount: amountOrZero, reason: reasonText }));
const reasonField = { name: "reason", label: "Reason", kind: "multiline", required: true } as const;
const Lines = ({ rows }: { rows: { key: string; label: React.ReactNode; value: string; strong?: boolean }[] }) => <ul className="px-4 text-sm">{rows.map((r) => <li key={r.key} className={r.strong ? "flex justify-between gap-4 border-t py-2 font-semibold" : "flex justify-between gap-4 py-1.5"}><span className="min-w-0">{r.label}</span><span className="tabular-nums">{r.value}</span></li>)}</ul>;

export function InvoiceModal({ id, onClose }: { id: string; onClose: () => void }) {
  const money = useMoney();
  const { can } = useSession();
  const refresh = useFeeRefresh();
  const [open, setOpen] = useState<"discount" | "waive" | "cancel">();
  const { data: v, error, refetch } = useQuery({ queryKey: ["invoice", id], queryFn: () => api.get<InvoiceDetail>(`/fees/invoices/${id}`), staleTime: 0 });
  const act = async (action: string, body: object, message: string) => { await api.post(`/fees/invoices/${id}/${action}`, body); toast.success(message); await refresh(); };
  const live = v && v.status !== "cancelled";
  const close = () => setOpen(undefined);
  return (
    <Modal title={v?.invoiceNumber ?? "Invoice"} badge={v && <StatusBadge status={v.status} />} description={v ? `${v.student.fullName}, ${v.student.admissionNumber}` : "Loading details"} onClose={onClose}>
      {error ? <ErrorState error={error} onRetry={() => void refetch()} /> : !v ? <ModalBody><FormSkeleton rows={5} /></ModalBody> : (
        <>
        <ModalBody className="px-0 py-0">
          <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2 border-b bg-area/7 px-6 py-4"><p><span className="block text-xs text-muted-foreground">{Number(v.balance) > 0 ? "Left to pay" : "Settled"}</span><span className="text-2xl font-semibold tracking-tight">{money(v.balance)}</span></p><div className="min-w-40 flex-1 pb-1.5 sm:max-w-56"><Meter value={share(Number(v.total) - Number(v.balance), Number(v.total))} tone={Number(v.balance) > 0 ? "area" : "good"} className="h-2" /></div></div>
          <div className="space-y-3 px-2 pb-4">
          <Facts items={[["For", v.title], ["Class", `${v.class.name}, ${v.session.name}`], ["Issued", formatDate(v.issuedOn)], ["Due", formatDate(v.dueOn)], ["Reason for discount", v.discountReason], ["Note", v.closedReason]]} />
          <Lines rows={[...v.items.map((i) => ({ key: i.id, label: i.description, value: money(i.amount) })), ...(Number(v.discount) ? [{ key: "d", label: "Discount", value: `− ${money(v.discount)}` }] : []), { key: "t", label: "Total", value: money(v.total), strong: true }, ...(Number(v.paid) ? [{ key: "p", label: "Paid", value: money(v.paid) }] : []), ...(live && Number(v.waived) ? [{ key: "w", label: "Waived", value: money(v.waived) }] : []), { key: "b", label: "Balance", value: money(v.balance), strong: true }]} />
          {v.allocations.length > 0 && <><h3 className="border-t px-4 pt-3 text-sm font-semibold">Payments</h3><Lines rows={v.allocations.map((a) => ({ key: a.id, label: <a href={receiptUrl(a.payment.id)} target="_blank" rel="noreferrer" className="font-medium text-primary hover:underline">{a.payment.receiptNumber}, {formatDate(a.payment.paidOn)}</a>, value: `${money(a.amount)}${Number(a.refunded) ? ` (${money(a.refunded)} refunded)` : ""}` }))} /></>}
          </div>
        </ModalBody>
        <ModalFooter>
          <ModalClose />
          {live && <>{can("fee.discount") && <Button variant="outline" onClick={() => setOpen("discount")}>Change discount</Button>}{can("fee.waive") && Number(v.balance) > 0 && <Button variant="outline" onClick={() => setOpen("waive")}>Waive balance</Button>}{can("fee.waive") && !Number(v.paid) && <Button variant="destructive" onClick={() => setOpen("cancel")}>Cancel invoice</Button>}</>}
        </ModalFooter>
        </>
      )}
      {v && open === "discount" && <FormModal title="Change discount" description={`${v.invoiceNumber}, ${money(v.subtotal)} before discount`} groups={[{ fields: [{ name: "amount", label: "Discount amount", required: true, max: Number(v.subtotal), hint: "Replaces the present discount. Enter 0 to remove it." }, reasonField] }]} schema={discountSchema} defaults={{ amount: Number(v.discount) ? v.discount : "" }} submitLabel="Save discount" onClose={close} onSubmit={(b) => act("discount", b, "Discount saved")} />}
      {v && open === "waive" && <FormModal destructive title="Waive balance" description={`${money(v.balance)} will no longer be owed on ${v.invoiceNumber}.`} groups={[{ fields: [reasonField] }]} schema={reasonSchema} submitLabel="Waive balance" onClose={close} onSubmit={(b) => act("waive", b, "Balance waived")} />}
      {v && open === "cancel" && <FormModal destructive title="Cancel invoice" description={`${v.invoiceNumber} stays on record as cancelled.`} groups={[{ fields: [reasonField] }]} schema={reasonSchema} submitLabel="Cancel invoice" onClose={close} onSubmit={(b) => act("cancel", b, "Invoice cancelled")} />}
    </Modal>
  );
}
export function PaymentModal({ id, onClose }: { id: string; onClose: () => void }) {
  const money = useMoney();
  const { can } = useSession();
  const refresh = useFeeRefresh();
  const [key, setKey] = useState<string>();
  const { data: p, error, refetch } = useQuery({ queryKey: ["payment", id], queryFn: () => api.get<PaymentDetail>(`/fees/payments/${id}`), staleTime: 0 });
  const left = p ? toPaise(p.amount) - toPaise(p.refunded) : 0;
  const schema = useMemo(() => formSchema(z.object({ amount: amountText.refine((a) => toPaise(a) <= left, "More than can be refunded"), reason: reasonText, reference: optionalText(100) })), [left]);
  const check = async (refundId: string) => { const { status } = await api.post<{ status: string }>(`/fees/refunds/${refundId}/check`); toast.info(status === "pending" ? "Razorpay has not finished this refund yet" : `Refund ${status}`); await refresh(); };
  return (
    <Modal title={p?.receiptNumber ?? "Payment"} description={p ? `${p.student.fullName}, ${p.student.admissionNumber}` : "Loading details"} onClose={onClose}>
      {error ? <ErrorState error={error} onRetry={() => void refetch()} /> : !p ? <ModalBody><FormSkeleton rows={5} /></ModalBody> : (
        <>
        <ModalBody className="space-y-3 px-2 py-1 pb-4">
          <Facts items={[["Amount", money(p.amount)], ["Refunded", Number(p.refunded) ? money(p.refunded) : null], ["Kept as advance", Number(p.unallocated) ? money(p.unallocated) : null], ["Date", formatDate(p.paidOn)], ["Method", humanize(p.method)], ["Reference", p.reference], ["Note", p.note], ["Received by", p.receiver?.name ?? (p.method === "razorpay" ? "Online" : null)]]} />
          <h3 className="border-t px-4 pt-3 text-sm font-semibold">Used for</h3><Lines rows={p.allocations.map((a) => ({ key: a.id, label: `${a.invoice.title} (${a.invoice.invoiceNumber})`, value: money(a.amount) }))} />
          {p.refunds.length > 0 && <><h3 className="border-t px-4 pt-3 text-sm font-semibold">Refunds</h3><ul className="px-4 text-sm">{p.refunds.map((f) => <li key={f.id} className="flex items-center justify-between gap-3 py-1.5"><span className="min-w-0">{f.reason}</span><span className="flex items-center gap-2 tabular-nums">{money(f.amount)}<StatusBadge status={f.status} />{f.status === "pending" && can("fee.refund") && <Button size="sm" variant="ghost" onClick={() => void check(f.id)}>Check</Button>}</span></li>)}</ul></>}
        </ModalBody>
        <ModalFooter>
          <ModalClose />
          <a href={receiptUrl(p.id)} target="_blank" rel="noreferrer" className={buttonVariants({ variant: "outline" })}><FileText /> Open receipt</a>{can("fee.refund") && left > 0 && <Button variant="destructive" onClick={() => setKey(crypto.randomUUID())}>Refund</Button>}
        </ModalFooter>
        </>
      )}
      {p && key && <FormModal destructive title="Refund payment" description={`${p.receiptNumber}. ${p.method === "razorpay" ? "Razorpay returns the money to the payer." : "Record this after you have returned the money."} The invoices are owed again unless you waive them.`} groups={[{ fields: [{ name: "amount", label: "Amount", required: true, max: left / 100 }, { name: "reference", label: "Reference", hint: "Transaction or voucher number" }, reasonField] }]} schema={schema} defaults={{ amount: (left / 100).toFixed(2) }} submitLabel="Refund" onClose={() => setKey(undefined)}
        onSubmit={async (b) => { const { status } = await api.post<{ status: string }>(`/fees/payments/${id}/refund`, b, { "Idempotency-Key": key }); toast.success(status === "pending" ? "Refund sent. Razorpay is still working on it." : "Refund recorded"); await refresh(); }} />}
    </Modal>
  );
}
export function CollectModal({ studentId, name, invoices, onClose }: { studentId: string; name: string; invoices: Invoice[]; onClose: () => void }) {
  const money = useMoney();
  const refresh = useFeeRefresh();
  // One key for the life of this form, so a double click or a retry after a lost answer is counted once.
  const [key] = useState(() => crypto.randomUUID());
  const owed = invoices.reduce((n, i) => n + toPaise(i.balance), 0);
  const schema = useMemo(() => formSchema(z.object({ amount: amountText.refine((a) => toPaise(a) <= owed, "More than is owed"), method: z.string().min(1, "Choose a method"), paidOn: requiredDate, reference: optionalText(100), note: optionalText(255) }).refine((v) => v.method === "cash" || v.reference, { path: ["reference"], message: "Enter the cheque or transaction number" })), [owed]);
  return <FormModal title="Collect payment" description={`${name}. ${money(owed / 100)} owed on ${invoices.length} invoice${invoices.length === 1 ? "" : "s"}. The oldest is paid first.`} groups={[{ fields: [{ name: "amount", label: "Amount", required: true, max: owed / 100 }, { name: "method", label: "Method", kind: "select", options: methods.filter((m) => m.value !== "razorpay"), required: true }, { name: "reference", label: "Cheque or transaction number", required: true, showIf: (v) => v.method !== "cash" }, { name: "paidOn", label: "Date", kind: "date", required: true, max: localToday }, { name: "note", label: "Note" }] }]} schema={schema} defaults={{ amount: (owed / 100).toFixed(2), method: "cash", paidOn: localToday() }} submitLabel="Collect payment" onClose={onClose}
    onSubmit={async (v) => {
      const res = await api.post<{ id: string; receiptNumber: string }>("/fees/payments", { ...v, studentId, invoiceIds: invoices.map((i) => i.id) }, { "Idempotency-Key": key });
      toast.success(`Receipt ${res.receiptNumber} created`, { action: { label: "Open receipt", onClick: () => window.open(receiptUrl(res.id), "_blank", "noopener") } });
      await refresh();
    }} />;
}
