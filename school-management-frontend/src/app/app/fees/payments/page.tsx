import type { Metadata } from "next";
import { RequirePermission } from "@/components/layout/page";
import { PaymentsPage } from "@/features/fees/fee-pages";

export const metadata: Metadata = { title: "Payments" };
export default function Page() {
  return <RequirePermission permission="fee.view"><PaymentsPage /></RequirePermission>;
}
