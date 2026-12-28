import type { Metadata } from "next";
import { RequirePermission } from "@/components/layout/page";
import { CollectPage } from "@/features/fees/fee-pages";

export const metadata: Metadata = { title: "Collect fees" };
export default function Page() {
  return <RequirePermission permission="fee.collect"><CollectPage /></RequirePermission>;
}
