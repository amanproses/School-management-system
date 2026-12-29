import type { Metadata } from "next";
import { RequirePermission } from "@/components/layout/page";
import { RouteDetailPage } from "@/features/transport/transport-pages";

export const metadata: Metadata = { title: "Route details" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <RequirePermission permission="transport.manage"><RouteDetailPage id={id} /></RequirePermission>;
}
