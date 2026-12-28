import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/feedback/loaders";
import { RequirePermission } from "@/components/layout/page";
import { ParentsPage } from "@/features/parents/parents-page";

export const metadata: Metadata = { title: "Parents" };
export default function Page() {
  return <RequirePermission permission={["parent.view","parent.manage"]}><Suspense fallback={<PageSkeleton />}><ParentsPage /></Suspense></RequirePermission>;
}
