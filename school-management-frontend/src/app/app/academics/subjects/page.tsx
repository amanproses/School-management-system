import type { Metadata } from "next";
import { RequirePermission } from "@/components/layout/page";
import { SubjectsPage } from "@/features/academics/pages";

export const metadata: Metadata = { title: "Subjects" };
export default function Page() {
  return <RequirePermission permission="academic.view"><SubjectsPage /></RequirePermission>;
}
