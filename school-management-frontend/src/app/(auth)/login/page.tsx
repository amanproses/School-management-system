import type { Metadata } from "next";
import { Suspense } from "react";
import { FormSkeleton } from "@/components/feedback/loaders";
import { LoginForm } from "@/features/auth/forms";

export const metadata: Metadata = { title: "Sign in" };
export default function Page() {
  return <Suspense fallback={<FormSkeleton rows={2} />}><LoginForm /></Suspense>;
}
