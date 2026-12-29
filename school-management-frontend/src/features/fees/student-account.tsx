"use client";
import { useQueries, useQuery } from "@tanstack/react-query";
import { ArrowRight, CalendarClock, CircleCheckBig, Download, Lock, ReceiptText, Wallet } from "lucide-react";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { FormSkeleton, LoadingButton } from "@/components/feedback/loaders";
import { EmptyState, ErrorState, StatusBadge } from "@/components/feedback/states";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useChildren } from "@/features/records/child-tabs";
import { Panel } from "@/features/records/panels";
import { toPaise } from "@/features/resources/schemas";
import { api, messageOf } from "@/lib/api";
import { formatDate, humanize, initials, localToday } from "@/lib/format";
import { payWithRazorpay, type Order } from "@/lib/razorpay";
import { useSession } from "@/lib/session";
import { cn } from "@/lib/utils";
import { CollectSheet, InvoiceSheet, PaymentSheet } from "./sheets";
import { receiptUrl, useFeeRefresh, useMoney, type Invoice, type Payment } from "./shared";

interface AccountData { student: { id: string; fullName: string; admissionNumber: string }; online: boolean; totals: { billed: string; paid: string; balance: string; overdue: string }; invoices: Invoice[]; payments: Payment[] }
const accountQuery = (studentId: string) => ({ queryKey: ["fee-account", studentId], queryFn: () => api.get<AccountData>(`/fees/students/${studentId}`), staleTime: 0 });

/** "Due in 5 days" is quicker to act on than a date alone. */
export function dueText(dueOn: string, today = localToday()) {
  const days = Math.round((Date.parse(dueOn) - Date.parse(today)) / 86_400_000);
  if (days < 0) return `${-days} ${days === -1 ? "day" : "days"} late`;
  return days === 0 ? "Due today" : days === 1 ? "Due tomorrow" : `Due in ${days} days`;
}
function Tile({ label, value, tone, children }: { label: string; value: string; tone?: "good" | "bad"; children?: ReactNode }) {
  return <div className="erp-card rounded-xl px-4 py-3"><dt className="text-xs text-muted-foreground">{label}</dt><dd><span className={cn("block text-lg font-semibold tracking-tight tabular-nums", tone === "good" && "text-success", tone === "bad" && "text-destructive")}>{value}</span>{children}</dd></div>;
}

/** One student's fees: what is owed, and what was paid. Clerks collect here and parents pay here. */
export function StudentAccount({ studentId, title }: { studentId: string; title?: string }) {
  const { can } = useSession();
  const money = useMoney();
  const refresh = useFeeRefresh();
  const [off, setOff] = useState<string[]>([]);
  const [open, setOpen] = useState<{ kind: "collect"; invoices: Invoice[] } | { kind: "invoice" | "payment"; id: string }>();
  const [paying, setPaying] = useState(false);
  const { data, error, refetch } = useQuery(accountQuery(studentId));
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
  const settled = data.invoices.filter((i) => Number(i.balance) <= 0);
  const canChoose = collect || online;
  const [billed, paid] = [Number(data.totals.billed), Number(data.totals.paid)];
  const share = billed ? Math.min(100, Math.round((paid / billed) * 100)) : 0;
  const invoiceRow = (i: Invoice) => {
    const owed = Number(i.balance) > 0;
    const picked = owed && canChoose && !off.includes(i.id);
    return (
      <li key={i.id} className={cn("flex items-center gap-3 px-4 py-3 transition-colors", picked && "bg-primary/5")}>
        {owed && canChoose ? <Checkbox aria-label={`Pay ${i.title}`} checked={picked} onCheckedChange={(on) => setOff(on ? off.filter((x) => x !== i.id) : [...off, i.id])} className="size-5" />
          : <span aria-hidden className={cn("flex size-9 shrink-0 items-center justify-center rounded-lg", owed ? "bg-primary/10 text-primary" : "bg-success/10 text-success")}>{owed ? <ReceiptText className="size-4" /> : <CircleCheckBig className="size-4" />}</span>}
        <button type="button" onClick={() => setOpen({ kind: "invoice", id: i.id })} className="min-w-0 flex-1 rounded text-left outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <span className="block truncate text-sm font-medium hover:text-primary hover:underline">{i.title}</span>
          <span className="block text-xs text-muted-foreground">{i.invoiceNumber} · {formatDate(i.dueOn)}{owed && <span className={cn("font-medium", i.status === "overdue" ? "text-destructive" : "text-foreground")}> · {dueText(i.dueOn)}</span>}</span>
        </button>
        <span className="flex shrink-0 flex-col items-end gap-1"><span className="text-sm font-semibold tabular-nums">{money(owed ? i.balance : i.total)}</span><StatusBadge status={i.status} />{owed && i.balance !== i.total && <span className="text-xs text-muted-foreground">of {money(i.total)}</span>}</span>
      </li>
    );
  };
  const payLabel = "h-12 w-full rounded-xl bg-white text-base font-semibold text-[#2438a8] shadow-lg hover:bg-white/90 focus-visible:ring-white/70 disabled:opacity-70";
  return (
    <div className="@container space-y-4">
      {title && <h2 className="sr-only">{title}</h2>}
      <div className="grid items-start gap-4 @4xl:grid-cols-[minmax(0,1fr)_20rem]">
        <aside aria-label="Payment" className="@4xl:sticky @4xl:top-20 @4xl:order-2">
          {due.length === 0 ? (
            <div className="erp-card flex flex-col items-center gap-2 rounded-xl px-5 py-8 text-center"><span aria-hidden className="flex size-12 items-center justify-center rounded-full bg-success/10 text-success"><CircleCheckBig className="size-6" /></span><p className="font-semibold">{data.invoices.length ? "All fees are paid" : "Nothing to pay"}</p><p className="text-sm text-muted-foreground">There is nothing due for {data.student.fullName}.</p></div>
          ) : (
            <div className="brand-gradient relative overflow-hidden rounded-xl p-5 text-white shadow-lg">
              <div aria-hidden className="auth-grid-pattern pointer-events-none absolute inset-0 opacity-60" />
              <div className="relative">
                <p className="flex items-center gap-2 text-sm text-white/90"><Wallet aria-hidden className="size-4" />{collect ? "Collecting" : canChoose ? "You are paying" : "Amount due"}</p>
                <p className="mt-1 text-3xl font-semibold tracking-tight tabular-nums" aria-live="polite">{money(canChoose ? amount : data.totals.balance)}</p>
                <p className="mt-1 text-sm text-white/90">{canChoose ? `${chosen.length} of ${due.length} unpaid ${due.length === 1 ? "invoice" : "invoices"} chosen` : `${due.length} unpaid ${due.length === 1 ? "invoice" : "invoices"}`}</p>
                <p className="mt-3 flex items-center gap-2 rounded-lg bg-black/15 px-3 py-2 text-sm"><CalendarClock aria-hidden className="size-4 shrink-0" />{Number(data.totals.overdue) ? `${money(data.totals.overdue)} is overdue` : `Next due ${formatDate(due[0]!.dueOn)}`}</p>
                {canChoose && <div className="mt-4 space-y-2">
                  {collect && <Button className={cn("btn-sheen", payLabel)} disabled={!chosen.length} onClick={() => setOpen({ kind: "collect", invoices: chosen })}>Collect {money(amount)} <ArrowRight aria-hidden /></Button>}
                  {online && <LoadingButton className={cn("btn-sheen", payLabel)} loading={paying} disabled={!chosen.length} onClick={() => void payOnline()}>Pay {money(amount)} <ArrowRight aria-hidden /></LoadingButton>}
                </div>}
                {canChoose && !chosen.length && <p className="mt-2 text-center text-sm text-white/90">Tick at least one invoice to continue</p>}
                {online && <p className="mt-3 flex items-center justify-center gap-1.5 text-xs text-white/90"><Lock aria-hidden className="size-3.5" />Secure payment by Razorpay</p>}
                {can("fee.pay") && !data.online && <p className="mt-3 text-sm text-white/90">Online payment is not available yet. Please pay at the school office.</p>}
              </div>
            </div>
          )}
        </aside>
        <div className="min-w-0 space-y-4">
          <dl className="grid grid-cols-2 gap-3 @2xl:grid-cols-4">
            <Tile label="Total fees" value={money(data.totals.billed)} />
            <Tile label="Paid" value={money(data.totals.paid)} tone="good"><span className="mt-1.5 flex items-center gap-2 text-xs text-muted-foreground"><span aria-hidden className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted"><span className="block h-full rounded-full bg-success" style={{ width: `${share}%` }} /></span>{share}%</span></Tile>
            <Tile label="Balance" value={money(data.totals.balance)} />
            <Tile label="Overdue" value={money(data.totals.overdue)} tone={Number(data.totals.overdue) ? "bad" : undefined} />
          </dl>
          {due.length > 0 && <Panel title={`To pay (${due.length})`} actions={canChoose && due.length > 1 && <Button size="sm" variant="ghost" onClick={() => setOff(chosen.length === due.length ? due.map((i) => i.id) : [])}>{chosen.length === due.length ? "Clear all" : "Choose all"}</Button>}><ul className="divide-y">{due.map(invoiceRow)}</ul></Panel>}
          {data.invoices.length === 0 && <Panel title="Invoices"><EmptyState title="No invoices yet" className="py-8" /></Panel>}
          {settled.length > 0 && <Panel title={`Settled invoices (${settled.length})`}><ul className="divide-y">{settled.map(invoiceRow)}</ul></Panel>}
          <Panel title="Payment history">{data.payments.length === 0 ? <EmptyState title="No payments yet" className="py-8" /> : <ul className="divide-y">{data.payments.map((p) => (
            <li key={p.id} className="flex items-center gap-3 px-4 py-3 text-sm">
              <button type="button" onClick={() => setOpen({ kind: "payment", id: p.id })} className="min-w-0 flex-1 rounded text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"><span className="block font-medium hover:text-primary hover:underline">{p.receiptNumber}</span><span className="text-xs text-muted-foreground">{formatDate(p.paidOn)} · {p.method === "razorpay" ? "Online" : humanize(p.method)}</span></button>
              <span className="text-right font-semibold tabular-nums">{money(p.amount)}{Number(p.refunded) > 0 && <span className="block text-xs font-normal text-muted-foreground">{money(p.refunded)} refunded</span>}</span>
              <a href={receiptUrl(p.id)} download={`${p.receiptNumber}.pdf`} aria-label={`Download receipt ${p.receiptNumber}`} className="flex size-8.5 shrink-0 items-center justify-center rounded-lg border text-muted-foreground outline-none transition-colors hover:border-primary/40 hover:text-primary focus-visible:ring-2 focus-visible:ring-ring"><Download aria-hidden className="size-4" /></a>
            </li>))}</ul>}</Panel>
        </div>
      </div>
      {open?.kind === "collect" && <CollectSheet studentId={studentId} name={data.student.fullName} invoices={open.invoices} onClose={close} />}
      {open?.kind === "invoice" && <InvoiceSheet id={open.id} onClose={close} />}
      {open?.kind === "payment" && <PaymentSheet id={open.id} onClose={close} />}
    </div>
  );
}

/** Fees for a parent or student. Each child shows what is owed, and the first one with something to pay is open. */
export function FamilyFees() {
  const money = useMoney();
  const [picked, setPicked] = useState<string>();
  const { data: children, error, refetch } = useChildren();
  const accounts = useQueries({ queries: (children ?? []).map((c) => accountQuery(c.id)) });
  if (error) return <ErrorState error={error} onRetry={() => void refetch()} />;
  if (!children || (children.length > 1 && accounts.some((a) => a.isPending))) return <FormSkeleton rows={6} />;
  if (!children.length) return <EmptyState title="No student is linked to your account" description="Ask the school office to link your child." />;
  if (children.length === 1) return <StudentAccount studentId={children[0]!.id} title={children[0]!.fullName} />;
  const owed = (at: number) => Number(accounts[at]?.data?.totals.balance ?? 0);
  const current = picked ?? (children.find((_, at) => owed(at) > 0) ?? children[0]!).id;
  // Held from the start, so paying the last invoice does not jump to another child.
  if (!picked) setPicked(current);
  return (
    <Tabs value={current} onValueChange={(v) => setPicked(String(v))} className="gap-4">
      <TabsList aria-label="Children" className="grid h-auto! w-full grid-cols-1 gap-3 rounded-none border-0 bg-transparent p-0 shadow-none sm:grid-cols-2 xl:grid-cols-3">
        {children.map((c, at) => (
          <TabsTrigger key={c.id} value={c.id} className="erp-card h-auto w-full justify-start gap-3 rounded-xl px-4 py-3 text-left whitespace-normal data-active:border-primary data-active:ring-1 data-active:ring-primary">
            <Avatar aria-hidden className="size-9"><AvatarFallback className="text-xs font-semibold">{initials(c.fullName)}</AvatarFallback></Avatar>
            <span className="min-w-0"><span className="block truncate text-sm font-semibold text-foreground">{c.fullName}</span>
              {accounts[at]?.data && <span className={cn("block text-xs font-medium", owed(at) > 0 ? "text-destructive" : "text-success")}>{owed(at) > 0 ? `${money(owed(at))} due` : "Nothing due"}</span>}</span>
          </TabsTrigger>
        ))}
      </TabsList>
      {children.map((c) => <TabsContent key={c.id} value={c.id}><StudentAccount studentId={c.id} title={c.fullName} /></TabsContent>)}
    </Tabs>
  );
}
