import type { Metadata } from "next";
import { RequirePermission } from "@/components/layout/page";
import { SchoolProfilePage } from "@/features/school/profile-form";

export const metadata: Metadata = { title: "School profile" };
export default function Page() {
  return <RequirePermission permission={["school.view","school.update"]}><SchoolProfilePage /></RequirePermission>;
}
