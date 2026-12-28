import type { Metadata } from "next";
import { RequirePermission } from "@/components/layout/page";
import { AnnouncementsPage } from "@/features/announcements/announcements-pages";

export const metadata: Metadata = { title: "Announcements" };
export default function Page() {
  return <RequirePermission permission="announcement.view"><AnnouncementsPage /></RequirePermission>;
}
