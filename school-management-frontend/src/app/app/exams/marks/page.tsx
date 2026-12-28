import type { Metadata } from "next";
import { RequirePermission } from "@/components/layout/page";
import { SheetsPage } from "@/features/exams/marks-pages";

export const metadata: Metadata = { title: "Marks" };
export default function Page() {
  return <RequirePermission permission={["exam.marks.enter", "exam.view_all"]}><SheetsPage /></RequirePermission>;
}
