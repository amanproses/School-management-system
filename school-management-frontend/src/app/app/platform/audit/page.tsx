import type { Metadata } from "next";
import { RequirePermission } from "@/components/layout/page";
import { AuditPage } from "@/features/audit/audit-page";

export const metadata: Metadata = { title: "Audit log" };
export default function Page() {
  return <RequirePermission permission="platform.audit.view"><AuditPage endpoint="/platform/audit-logs" /></RequirePermission>;
}
