import type { Metadata } from "next";
import { RequirePermission } from "@/components/layout/page";
import { StudentsPage } from "@/features/students/students-page";

export const metadata: Metadata = { title: "Students" };
export default function Page() {
  return <RequirePermission permission="student.view"><StudentsPage /></RequirePermission>;
}
