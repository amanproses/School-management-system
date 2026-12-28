import type { Metadata } from "next";
import { RequirePermission } from "@/components/layout/page";
import { TransportSetupPage } from "@/features/transport/transport-pages";

export const metadata: Metadata = { title: "Routes & stops" };
export default function Page() {
  return <RequirePermission permission="transport.manage"><TransportSetupPage /></RequirePermission>;
}
