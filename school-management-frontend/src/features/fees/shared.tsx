"use client";
import { useQueryClient } from "@tanstack/react-query";
import { asOptions } from "@/features/records/people-fields";
import { formatMoney } from "@/lib/format";
import { useSession } from "@/lib/session";

export interface Invoice { id: string; invoiceNumber: string; studentId: string; title: string; dueOn: string; issuedOn: string; subtotal: string; discount: string; total: string; paid: string; waived: string; balance: string; status: string }
export interface Payment { id: string; receiptNumber: string; studentId: string; amount: string; refunded: string; unallocated: string; method: string; paidOn: string; reference: string | null; note: string | null }
export const invoiceStatuses = asOptions(["pending", "partially_paid", "overdue", "paid", "waived", "cancelled"]);
export const methods = asOptions(["cash", "cheque", "bank_transfer", "razorpay"]);
export const receiptUrl = (id: string) => `/api/v1/fees/payments/${id}/receipt`;
export function useMoney() {
  const { school } = useSession();
  return (v: string | number | null | undefined) => formatMoney(v, school?.currency, school?.locale);
}
export function useFeeRefresh() {
  const client = useQueryClient();
  return () => Promise.all([["fee-account"], ["invoice"], ["payment"], ["fee-summary"], ["grid", "/fees/invoices"], ["grid", "/fees/payments"], ["grid", "/fees/refunds"]].map((queryKey) => client.invalidateQueries({ queryKey })));
}
