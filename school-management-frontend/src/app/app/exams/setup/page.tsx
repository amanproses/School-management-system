import type { Metadata } from "next";
import { RequirePermission } from "@/components/layout/page";
import { ExamSetupPage } from "@/features/exams/setup-page";

export const metadata: Metadata = { title: "Exam settings" };
export default function Page() {
  return <RequirePermission permission="exam.create"><ExamSetupPage /></RequirePermission>;
}
