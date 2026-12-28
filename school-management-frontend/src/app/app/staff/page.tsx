import type { Metadata } from "next";
import { RequirePermission } from "@/components/layout/page";
import { StaffPage } from "@/features/staff/staff-pages";

export const metadata: Metadata = { title: "Staff" };
export default function Page() {
  return <RequirePermission permission={["employee.view","teacher.view"]}><StaffPage /></RequirePermission>;
}
