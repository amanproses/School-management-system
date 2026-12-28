import type { Metadata } from "next";
import { RequirePermission } from "@/components/layout/page";
import { IssuesPage } from "@/features/library/library-pages";

export const metadata: Metadata = { title: "Issued books" };
export default function Page() {
  return <RequirePermission permission="library.view"><IssuesPage /></RequirePermission>;
}
