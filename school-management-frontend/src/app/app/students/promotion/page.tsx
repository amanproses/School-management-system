import type { Metadata } from "next";
import { RequirePermission } from "@/components/layout/page";
import { PromotionPage } from "@/features/students/promotion-page";

export const metadata: Metadata = { title: "Promote students" };
export default function Page() {
  return <RequirePermission permission="student.promote"><PromotionPage /></RequirePermission>;
}
