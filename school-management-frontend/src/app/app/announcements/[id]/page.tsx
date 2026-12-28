import type { Metadata } from "next";
import { RequirePermission } from "@/components/layout/page";
import { AnnouncementDetailPage } from "@/features/announcements/announcements-pages";

export const metadata: Metadata = { title: "Announcement" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <RequirePermission permission="announcement.view"><AnnouncementDetailPage id={id} /></RequirePermission>;
}
