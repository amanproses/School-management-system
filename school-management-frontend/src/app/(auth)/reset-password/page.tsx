import type { Metadata } from "next";
import { Suspense } from "react";
import { FormSkeleton } from "@/components/feedback/loaders";
import { SetPasswordForm } from "@/features/auth/forms";

export const metadata: Metadata = { title: "New password" };
export default function Page() {
  return <Suspense fallback={<FormSkeleton rows={2} />}><SetPasswordForm purpose="reset-password" /></Suspense>;
}
