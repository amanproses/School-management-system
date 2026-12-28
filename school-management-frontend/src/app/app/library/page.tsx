import type { Metadata } from "next";
import { RequirePermission } from "@/components/layout/page";
import { LibraryPage } from "@/features/library/library-pages";

export const metadata: Metadata = { title: "Library" };
export default function Page() {
  return <RequirePermission permission="library.view"><LibraryPage /></RequirePermission>;
}
