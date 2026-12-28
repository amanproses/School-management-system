import type { Metadata } from "next";
import { RequirePermission } from "@/components/layout/page";
import { DesignationsPage } from "@/features/academics/pages";

export const metadata: Metadata = { title: "Designations" };
export default function Page() {
  return <RequirePermission permission="academic.view"><DesignationsPage /></RequirePermission>;
}
