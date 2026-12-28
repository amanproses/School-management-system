import type { Metadata } from "next";
import { RolesPage } from "@/features/roles/roles-page";
import { RequirePermission } from "@/components/layout/page";

export const metadata: Metadata = { title: "Roles" };
export default function Page() {
  return <RequirePermission permission="role.view"><RolesPage /></RequirePermission>;
}
