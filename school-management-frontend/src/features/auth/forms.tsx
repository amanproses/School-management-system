"use client";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState, type ReactNode } from "react";
import { useForm } from "react-hook-form";
import type { z } from "zod";
import { FormSkeleton, LoadingButton } from "@/components/feedback/loaders";
import { showFormError, TextField } from "@/components/forms/fields";
import { api, messageOf } from "@/lib/api";
import { emailOnlySchema, loginSchema, safeNext, setPasswordSchema } from "./schemas";

const Heading = ({ title, children }: { title: string; children?: ReactNode }) => (
  <div className="mb-4"><h1 className="text-base font-semibold">{title}</h1>{children && <p className="mt-1 text-sm text-muted-foreground">{children}</p>}</div>
);
const TextLink = ({ href, children }: { href: string; children: ReactNode }) => <Link href={href} className="text-sm font-medium text-primary underline-offset-4 hover:underline">{children}</Link>;

export function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const client = useQueryClient();
  const [problem, setProblem] = useState<string>();
  const { control, handleSubmit, formState } = useForm<z.infer<typeof loginSchema>>({ resolver: zodResolver(loginSchema), defaultValues: { email: "", password: "" } });
  const submit = handleSubmit(async (values) => {
    setProblem(undefined);
    try {
      await api.post("/auth/login", values);
      client.clear();
      router.replace(safeNext(params.get("next")));
    } catch (error) {
      setProblem(messageOf(error));
    }
  });
  return (
    <form onSubmit={(e) => void submit(e)} noValidate className="space-y-4">
      <Heading title="Sign in" />
      {problem && <p role="alert" className="rounded-md border border-destructive/25 bg-destructive/8 px-3 py-2 text-sm text-red-700">{problem}</p>}
      <TextField control={control} name="email" label="Email" type="email" autoComplete="username" />
      <TextField control={control} name="password" label="Password" type="password" autoComplete="current-password" />
      <LoadingButton type="submit" className="w-full" loading={formState.isSubmitting || formState.isSubmitSuccessful && !problem}>Sign in</LoadingButton>
      <div className="flex flex-wrap justify-between gap-2"><TextLink href="/forgot-password">Forgot your password?</TextLink><TextLink href="/register">Register a school</TextLink></div>
    </form>
  );
}
export function ForgotPasswordForm() {
  const [sent, setSent] = useState(false);
  const { control, handleSubmit, setError, formState } = useForm<z.infer<typeof emailOnlySchema>>({ resolver: zodResolver(emailOnlySchema), defaultValues: { email: "" } });
  if (sent) return <><Heading title="Check your email">If an account uses that address, a reset link is on its way. It works for one hour.</Heading><TextLink href="/login">Back to sign in</TextLink></>;
  const submit = handleSubmit(async (values) => {
    try {
      await api.post("/auth/forgot-password", values);
      setSent(true);
    } catch (error) {
      showFormError(error, setError, ["email"]);
    }
  });
  return (
    <form onSubmit={(e) => void submit(e)} noValidate className="space-y-4">
      <Heading title="Reset your password">Enter your email and we will send you a link.</Heading>
      <TextField control={control} name="email" label="Email" type="email" autoComplete="username" />
      <LoadingButton type="submit" className="w-full" loading={formState.isSubmitting}>Send link</LoadingButton>
      <TextLink href="/login">Back to sign in</TextLink>
    </form>
  );
}
export function SetPasswordForm({ purpose }: { purpose: "activate" | "reset-password" }) {
  const token = useSearchParams().get("token") ?? "";
  const activating = purpose === "activate";
  const [done, setDone] = useState(false);
  const account = useQuery({ queryKey: ["activation", token], queryFn: () => api.get<{ name: string; email: string }>(`/auth/activation?token=${encodeURIComponent(token)}`), enabled: activating && token !== "" && !done, retry: false });
  const { control, handleSubmit, setError, formState } = useForm<z.infer<typeof setPasswordSchema>>({ resolver: zodResolver(setPasswordSchema), defaultValues: { password: "", confirm: "" } });

  if (done) return <><Heading title={activating ? "Your account is ready" : "Password changed"}>Sign in with your new password.</Heading><TextLink href="/login">Go to sign in</TextLink></>;
  if (!token || account.error) return <><Heading title="This link does not work">{account.error ? messageOf(account.error) : "The link is incomplete. Open it again from your email."}</Heading><TextLink href="/login">Go to sign in</TextLink></>;
  if (activating && account.isPending) return <FormSkeleton rows={2} />;
  const submit = handleSubmit(async ({ password }) => {
    try {
      await api.post(`/auth/${purpose}`, { token, password });
      setDone(true);
    } catch (error) {
      showFormError(error, setError, ["password"]);
    }
  });
  return (
    <form onSubmit={(e) => void submit(e)} noValidate className="space-y-4">
      <Heading title={activating ? `Welcome, ${account.data?.name ?? ""}` : "Choose a new password"}>{activating ? `Choose a password for ${account.data?.email ?? "your account"}.` : undefined}</Heading>
      <TextField control={control} name="password" label="New password" type="password" autoComplete="new-password" hint="At least 10 characters, with a letter and a number" />
      <TextField control={control} name="confirm" label="Confirm password" type="password" autoComplete="new-password" />
      <LoadingButton type="submit" className="w-full" loading={formState.isSubmitting}>{activating ? "Activate account" : "Change password"}</LoadingButton>
    </form>
  );
}
