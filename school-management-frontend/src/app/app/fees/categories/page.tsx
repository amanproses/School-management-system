import type { Metadata } from "next";
import { RequirePermission } from "@/components/layout/page";
import { FeeCategoriesPage } from "@/features/academics/pages";

export const metadata: Metadata = { title: "Fee categories" };
export default function Page() {
  return <RequirePermission permission={["fee.create","fee.collect"]}><FeeCategoriesPage /></RequirePermission>;
}
