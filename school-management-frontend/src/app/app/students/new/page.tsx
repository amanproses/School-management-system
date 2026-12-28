import type { Metadata } from "next";
import { RequirePermission } from "@/components/layout/page";
import { NewStudentPage } from "@/features/students/student-form";

export const metadata: Metadata = { title: "Register student" };
export default function Page() {
  return <RequirePermission permission="student.create"><NewStudentPage /></RequirePermission>;
}
