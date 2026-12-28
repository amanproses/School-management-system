import type { Metadata } from "next";
import { RequirePermission } from "@/components/layout/page";
import { SessionsPage } from "@/features/academics/pages";

export const metadata: Metadata = { title: "Academic sessions" };
export default function Page() {
  return <RequirePermission permission="academic.view"><SessionsPage /></RequirePermission>;
}
