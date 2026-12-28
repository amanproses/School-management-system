import type { Metadata } from "next";
import { RequirePermission } from "@/components/layout/page";
import { SectionsPage } from "@/features/academics/pages";

export const metadata: Metadata = { title: "Sections" };
export default function Page() {
  return <RequirePermission permission="academic.view"><SectionsPage /></RequirePermission>;
}
