import type { Metadata } from "next";
import { RequirePermission } from "@/components/layout/page";
import { DepartmentsPage } from "@/features/academics/pages";

export const metadata: Metadata = { title: "Departments" };
export default function Page() {
  return <RequirePermission permission="academic.view"><DepartmentsPage /></RequirePermission>;
}
