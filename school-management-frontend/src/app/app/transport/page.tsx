import type { Metadata } from "next";
import { RequirePermission } from "@/components/layout/page";
import { TransportPage } from "@/features/transport/transport-pages";

export const metadata: Metadata = { title: "Transport" };
export default function Page() {
  return <RequirePermission permission="transport.view"><TransportPage /></RequirePermission>;
}
