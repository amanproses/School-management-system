import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/feedback/loaders";
import { RequirePermission } from "@/components/layout/page";
import { ExamDetail } from "@/features/exams/exam-pages";

export const metadata: Metadata = { title: "Examination" };
export default function Page({ params }: PageProps<"/app/exams/[id]">) {
  return <RequirePermission permission="exam.view"><Suspense fallback={<PageSkeleton />}>{params.then(({ id }) => <ExamDetail key={id} id={id} />)}</Suspense></RequirePermission>;
}
