import type { Metadata } from "next";
import { RequirePermission } from "@/components/layout/page";
import { TimetablePage } from "@/features/timetable/timetable-page";

export const metadata: Metadata = { title: "Timetable" };
export default function Page() {
  return <RequirePermission permission="timetable.view"><TimetablePage /></RequirePermission>;
}
