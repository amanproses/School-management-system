import type { Metadata } from "next";
import { RequirePermission } from "@/components/layout/page";
import { ExamsPage } from "@/features/exams/exam-pages";

export const metadata: Metadata = { title: "Examinations" };
export default function Page() {
  return <RequirePermission permission="exam.view"><ExamsPage /></RequirePermission>;
}
