import type { Metadata } from "next";
import { RequirePermission } from "@/components/layout/page";
import { SettingsPage } from "@/features/platform/simple-pages";

export const metadata: Metadata = { title: "Settings" };
export default function Page() {
  return <RequirePermission permission="platform.settings.manage"><SettingsPage /></RequirePermission>;
}
