import type { Metadata } from "next";
import { RequirePermission } from "@/components/layout/page";
import { PlansPage } from "@/features/platform/simple-pages";

export const metadata: Metadata = { title: "Plans" };
export default function Page() {
  return <RequirePermission permission="platform.plans.view"><PlansPage /></RequirePermission>;
}
