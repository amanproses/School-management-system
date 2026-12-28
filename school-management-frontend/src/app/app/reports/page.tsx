import type { Metadata } from "next";
import { RequirePermission } from "@/components/layout/page";
import { ReportsPage } from "@/features/reports/reports-page";

export const metadata: Metadata = { title: "Reports" };
export default function Page() {
  return <RequirePermission permission={["reports.view", "reports.financial", "reports.administrative"]}><ReportsPage /></RequirePermission>;
}
