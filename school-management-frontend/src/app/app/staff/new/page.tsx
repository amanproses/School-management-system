import type { Metadata } from "next";
import { RequirePermission } from "@/components/layout/page";
import { NewStaffPage } from "@/features/staff/staff-form";

export const metadata: Metadata = { title: "Register staff" };
export default function Page() {
  return <RequirePermission permission={["employee.create","teacher.create"]}><NewStaffPage /></RequirePermission>;
}
