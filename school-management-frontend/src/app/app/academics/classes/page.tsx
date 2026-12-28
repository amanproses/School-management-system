import type { Metadata } from "next";
import { RequirePermission } from "@/components/layout/page";
import { ClassesPage } from "@/features/academics/pages";

export const metadata: Metadata = { title: "Classes" };
export default function Page() {
  return <RequirePermission permission="academic.view"><ClassesPage /></RequirePermission>;
}
