import type { Metadata } from "next";
import { RequirePermission } from "@/components/layout/page";
import { ApplicationsPage } from "@/features/platform/applications-page";

export const metadata: Metadata = { title: "School applications" };
export default function Page() {
  return <RequirePermission permission="platform.registrations.view"><ApplicationsPage /></RequirePermission>;
}
