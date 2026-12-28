import type { Metadata } from "next";
import { RequirePermission } from "@/components/layout/page";
import { ResultsPage } from "@/features/exams/result-pages";

export const metadata: Metadata = { title: "Results" };
export default function Page() {
  return <RequirePermission permission="exam.view"><ResultsPage /></RequirePermission>;
}
