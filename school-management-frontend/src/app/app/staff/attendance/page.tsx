import type { Metadata } from "next";
import { RequirePermission } from "@/components/layout/page";
import { StaffAttendancePage } from "@/features/staff/staff-attendance";

export const metadata: Metadata = { title: "Staff attendance" };
export default function Page() {
  return <RequirePermission permission={["employee_attendance.view","employee_attendance.mark"]}><StaffAttendancePage /></RequirePermission>;
}
