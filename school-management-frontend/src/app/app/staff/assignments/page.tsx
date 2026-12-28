import type { Metadata } from "next";
import { RequirePermission } from "@/components/layout/page";
import { AssignmentsPage } from "@/features/staff/staff-pages";

export const metadata: Metadata = { title: "Teaching assignments" };
export default function Page() {
  return <RequirePermission permission="teacher.view"><AssignmentsPage /></RequirePermission>;
}
