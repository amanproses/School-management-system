import type { Metadata } from "next";
import { RequirePermission } from "@/components/layout/page";
import { AttendancePage } from "@/features/attendance/attendance-page";

export const metadata: Metadata = { title: "Attendance" };
export default function Page() {
  return <RequirePermission permission={["attendance.view", "attendance.mark"]}><AttendancePage /></RequirePermission>;
}
