import type { Metadata } from "next";
import { RequirePermission } from "@/components/layout/page";
import { HomeworkPage } from "@/features/homework/homework-pages";

export const metadata: Metadata = { title: "Homework" };
export default function Page() {
  return <RequirePermission permission="homework.view"><HomeworkPage /></RequirePermission>;
}
