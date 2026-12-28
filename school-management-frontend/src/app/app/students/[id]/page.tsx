import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/feedback/loaders";
import { RequirePermission } from "@/components/layout/page";
import { StudentProfile } from "@/features/students/student-profile";

export const metadata: Metadata = { title: "Student" };
export default function Page({ params }: PageProps<"/app/students/[id]">) {
  return <RequirePermission permission={"student.view"}><Suspense fallback={<PageSkeleton />}>{params.then(({ id }) => <StudentProfile key={id} id={id} />)}</Suspense></RequirePermission>;
}
