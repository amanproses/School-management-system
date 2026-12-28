import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/feedback/loaders";
import { RequirePermission } from "@/components/layout/page";
import { StaffProfile } from "@/features/staff/staff-pages";

export const metadata: Metadata = { title: "Staff member" };
export default function Page({ params }: PageProps<"/app/staff/[id]">) {
  return <RequirePermission permission={["employee.view","teacher.view"]}><Suspense fallback={<PageSkeleton />}>{params.then(({ id }) => <StaffProfile key={id} id={id} />)}</Suspense></RequirePermission>;
}
