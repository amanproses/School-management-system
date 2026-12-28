import type { Metadata } from "next";
import { RequirePermission } from "@/components/layout/page";
import { RoomsPage } from "@/features/academics/pages";

export const metadata: Metadata = { title: "Rooms" };
export default function Page() {
  return <RequirePermission permission="academic.view"><RoomsPage /></RequirePermission>;
}
