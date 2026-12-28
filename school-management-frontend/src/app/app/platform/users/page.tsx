import type { Metadata } from "next";
import { RequirePermission } from "@/components/layout/page";
import { PlatformUsersPage } from "@/features/platform/simple-pages";

export const metadata: Metadata = { title: "Platform users" };
export default function Page() {
  return <RequirePermission permission="platform.users.view"><PlatformUsersPage /></RequirePermission>;
}
