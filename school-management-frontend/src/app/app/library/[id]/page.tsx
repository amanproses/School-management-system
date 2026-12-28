import type { Metadata } from "next";
import { RequirePermission } from "@/components/layout/page";
import { BookDetailPage } from "@/features/library/library-pages";

export const metadata: Metadata = { title: "Book details" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <RequirePermission permission="library.view"><BookDetailPage id={id} /></RequirePermission>;
}
