"use client";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { FormSkeleton, LoadingButton } from "@/components/feedback/loaders";
import { EmptyState, ErrorState, StatusBadge } from "@/components/feedback/states";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Panel } from "@/features/records/panels";
import { toPaise } from "@/features/resources/schemas";
import { api, messageOf } from "@/lib/api";
import { formatDate, humanize } from "@/lib/format";
import { payWithRazorpay, type Order } from "@/lib/razorpay";
import { useSession } from "@/lib/session";
import { CollectSheet, InvoiceSheet, PaymentSheet } from "./sheets";
import { useFeeRefresh, useMoney, type Invoice, type Payment } from "./shared";

interface AccountData { student: { id: string; fullName: string; admissionNumber: string }; online: boolean; totals: { billed: string; paid: string; balance: string; overdue: string }; invoices: Invoice[]; payments: Payment[] }
/** One student's fees: what is owed, and what was paid. Clerks collect here and parents pay here. */
export function StudentAccount({ studentId, title }: { studentId: string; title?: string }) {
  const { can } = useSession();
  const money = useMoney();
  const refresh = useFeeRefresh();
  const [off, setOff] = useState<string[]>([]);
  const [open, setOpen] = useState<{ kind: "collect"; invoices: Invoice[] } | { kind: "invoice" | "payment"; id: string }>();
  const [paying, setPaying] = useState(false);
  const { data, error, refetch } = useQuery({ queryKey: ["fee-account", studentId], queryFn: () => api.get<AccountData>(`/fees/students/${studentId}`), staleTime: 0 });
  if (error) return <ErrorState error={error} onRetry={() => void refetch()} />;
  if (!data) return <FormSkeleton rows={4} />;
  const [collect, online] = [can("fee.collect"), can("fee.pay") && data.online];
  const due = data.invoices.filter((i) => Number(i.balance) > 0);
  const chosen = due.filter((i) => !off.includes(i.id));
  const amount = chosen.reduce((n, i) => n + toPaise(i.balance), 0) / 100;
  const payOnline = async () => {
    setPaying(true);
    try {
      const order = await api.post<Order>("/fees/checkout", { studentId, invoiceIds: chosen.map((i) => i.id) });
      const result = await payWithRazorpay(order);
      if (!result) { toast.info("Payment was not completed"); return; }
      const { receiptNumber } = await api.post<{ receiptNumber: string }>("/fees/checkout/verify", result);
      toast.success(`Payment received. Receipt ${receiptNumber}`);
    } catch (e) { toast.error(messageOf(e)); } finally { setPaying(false); await refresh(); }
  };
  const close = () => setOpen(undefined);
  return (
    <div className="space-y-4">
      <Panel title={title ?? "Fees"} actions={due.length > 0 && (collect || online) ? <>{collect && <Button size="sm" disabled={!chosen.length} onClick={() => setOpen({ kind: "collect", invoices: chosen })}>Collect {money(amount)}</Button>}{online && <LoadingButton size="sm" loading={paying} disabled={!chosen.length} onClick={() => void payOnline()}>Pay {money(amount)}</LoadingButton>}</> : undefined}>
        <dl className="grid grid-cols-2 gap-x-6 gap-y-3 px-4 py-3 sm:grid-cols-4">{([["Billed", data.totals.billed], ["Paid", data.totals.paid], ["Balance", data.totals.balance], ["Overdue", data.totals.overdue]] as const).map(([k, v]) => <div key={k}><dt className="text-xs text-muted-foreground">{k}</dt><dd className={k === "Overdue" && Number(v) ? "font-semibold text-destructive tabular-nums" : "font-semibold tabular-nums"}>{money(v)}</dd></div>)}</dl>
        {can("fee.pay") && !data.online && due.length > 0 && <p className="border-t px-4 py-2 text-sm text-muted-foreground">Online payment is not available yet. Please pay at the school office.</p>}
        {data.invoices.length === 0 ? <EmptyState title="No invoices yet" className="border-t py-8" /> : <ul className="divide-y border-t">{data.invoices.map((i) => (
          <li key={i.id} className="flex items-center gap-3 px-4 py-2 text-sm">
            {(collect || online) && (Number(i.balance) > 0 ? <Checkbox aria-label={`Pay ${i.title}`} checked={!off.includes(i.id)} onCheckedChange={(on) => setOff(on ? off.filter((x) => x !== i.id) : [...off, i.id])} /> : <span aria-hidden className="w-4" />)}
            <button type="button" onClick={() => setOpen({ kind: "invoice", id: i.id })} className="min-w-0 flex-1 text-left outline-none focus-visible:underline"><span className="block truncate font-medium text-primary hover:underline">{i.title}</span><span className="text-xs text-muted-foreground">{i.invoiceNumber}, due {formatDate(i.dueOn)}</span></button>
            <span className="text-right"><span className="block font-medium tabular-nums">{money(Number(i.balance) ? i.balance : i.total)}</span>{Number(i.balance) > 0 && i.balance !== i.total && <span className="text-xs text-muted-foreground">of {money(i.total)}</span>}</span><StatusBadge status={i.status} />
          </li>))}</ul>}
      </Panel>
      <Panel title="Payments">{data.payments.length === 0 ? <EmptyState title="No payments yet" className="py-8" /> : <ul className="divide-y">{data.payments.map((p) => <li key={p.id} className="flex items-center justify-between gap-3 px-4 py-2 text-sm"><button type="button" onClick={() => setOpen({ kind: "payment", id: p.id })} className="min-w-0 text-left outline-none focus-visible:underline"><span className="block font-medium text-primary hover:underline">{p.receiptNumber}</span><span className="text-xs text-muted-foreground">{formatDate(p.paidOn)}, {humanize(p.method).toLowerCase()}</span></button><span className="text-right font-medium tabular-nums">{money(p.amount)}{Number(p.refunded) > 0 && <span className="block text-xs font-normal text-muted-foreground">{money(p.refunded)} refunded</span>}</span></li>)}</ul>}</Panel>
      {open?.kind === "collect" && <CollectSheet studentId={studentId} name={data.student.fullName} invoices={open.invoices} onClose={close} />}
      {open?.kind === "invoice" && <InvoiceSheet id={open.id} onClose={close} />}
      {open?.kind === "payment" && <PaymentSheet id={open.id} onClose={close} />}
    </div>
  );
}
