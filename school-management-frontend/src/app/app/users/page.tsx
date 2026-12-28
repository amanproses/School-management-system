import type { Metadata } from "next";
import { UsersPage } from "@/features/users/users-page";
import { RequirePermission } from "@/components/layout/page";

export const metadata: Metadata = { title: "Users" };
export default function Page() {
  return <RequirePermission permission="user.view"><UsersPage /></RequirePermission>;
}
