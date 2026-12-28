import type { Metadata } from "next";
import { AuditPage } from "@/features/audit/audit-page";
import { RequirePermission } from "@/components/layout/page";

export const metadata: Metadata = { title: "Audit log" };
export default function Page() {
  return <RequirePermission permission="audit.view"><AuditPage /></RequirePermission>;
}
