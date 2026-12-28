import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/feedback/loaders";
import { RequirePermission } from "@/components/layout/page";
import { MarkSheetPage } from "@/features/exams/marks-pages";

export const metadata: Metadata = { title: "Marks" };
export default function Page({ params }: PageProps<"/app/exams/marks/[id]">) {
  return <RequirePermission permission="exam.view"><Suspense fallback={<PageSkeleton />}>{params.then(({ id }) => <MarkSheetPage key={id} id={id} />)}</Suspense></RequirePermission>;
}
