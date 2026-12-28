import type { Metadata } from "next";
import { Suspense } from "react";
import { FormSkeleton } from "@/components/feedback/loaders";
import { ForgotPasswordForm } from "@/features/auth/forms";

export const metadata: Metadata = { title: "Reset password" };
export default function Page() {
  return <Suspense fallback={<FormSkeleton rows={2} />}><ForgotPasswordForm /></Suspense>;
}
