import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/feedback/loaders";
import { RequirePermission } from "@/components/layout/page";
import { HomeworkDetail } from "@/features/homework/homework-pages";

export const metadata: Metadata = { title: "Homework" };
export default function Page({ params }: PageProps<"/app/homework/[id]">) {
  return <RequirePermission permission={"homework.view"}><Suspense fallback={<PageSkeleton />}>{params.then(({ id }) => <HomeworkDetail key={id} id={id} />)}</Suspense></RequirePermission>;
}
