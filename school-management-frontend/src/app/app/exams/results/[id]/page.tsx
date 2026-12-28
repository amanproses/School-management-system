import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/feedback/loaders";
import { RequirePermission } from "@/components/layout/page";
import { ReportCardPage } from "@/features/exams/result-pages";

export const metadata: Metadata = { title: "Report card" };
export default function Page({ params }: PageProps<"/app/exams/results/[id]">) {
  return <RequirePermission permission="exam.view"><Suspense fallback={<PageSkeleton />}>{params.then(({ id }) => <ReportCardPage key={id} id={id} />)}</Suspense></RequirePermission>;
}
