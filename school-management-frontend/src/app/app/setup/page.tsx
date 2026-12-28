import type { Metadata } from "next";
import { RequirePermission } from "@/components/layout/page";
import { SetupPage } from "@/features/setup/setup-page";

export const metadata: Metadata = { title: "Set up your school" };
export default function Page() {
  return <RequirePermission permission="school.update"><SetupPage /></RequirePermission>;
}
