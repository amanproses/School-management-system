import type { Metadata } from "next";
import { RequirePermission } from "@/components/layout/page";
import { LeavePage } from "@/features/leave/leave-page";

export const metadata: Metadata = { title: "Leave" };
export default function Page() {
  return <RequirePermission permission={["leave.apply","leave.view"]}><LeavePage /></RequirePermission>;
}
