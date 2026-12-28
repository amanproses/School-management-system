import type { Metadata } from "next";
import { RequirePermission } from "@/components/layout/page";
import { SchoolsPage } from "@/features/platform/schools-page";

export const metadata: Metadata = { title: "Schools" };
export default function Page() {
  return <RequirePermission permission="platform.schools.view"><SchoolsPage /></RequirePermission>;
}
