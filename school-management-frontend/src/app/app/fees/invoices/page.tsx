import type { Metadata } from "next";
import { RequirePermission } from "@/components/layout/page";
import { InvoicesPage } from "@/features/fees/fee-pages";

export const metadata: Metadata = { title: "Fees" };
export default function Page() {
  return <RequirePermission permission="fee.view"><InvoicesPage /></RequirePermission>;
}
