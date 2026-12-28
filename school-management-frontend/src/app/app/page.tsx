import type { Metadata } from "next";
import { Home } from "@/features/dashboard/home";


export const metadata: Metadata = { title: "Dashboard" };
export default function Page() {
  return <Home />;
}
