import type { Metadata } from "next";
import { RequirePermission } from "@/components/layout/page";
import { DiscountsPage } from "@/features/fees/fee-pages";

export const metadata: Metadata = { title: "Discounts" };
export default function Page() {
  return <RequirePermission permission="fee.discount"><DiscountsPage /></RequirePermission>;
}
