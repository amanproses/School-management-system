import type { Metadata } from "next";
import { RequirePermission } from "@/components/layout/page";
import { FeeStructuresPage } from "@/features/fees/structures-page";

export const metadata: Metadata = { title: "Fee structures" };
export default function Page() {
  return <RequirePermission permission={["fee.create","fee.collect"]}><FeeStructuresPage /></RequirePermission>;
}
