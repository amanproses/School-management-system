import type { Metadata } from "next";
import { RequirePermission } from "@/components/layout/page";
import { AdmissionsPage } from "@/features/admissions/admissions-page";

export const metadata: Metadata = { title: "Admissions" };
export default function Page() {
  return <RequirePermission permission="admission.view"><AdmissionsPage /></RequirePermission>;
}
