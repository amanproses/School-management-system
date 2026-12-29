"use client";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import type { z } from "zod";
import { FormSkeleton, LoadingButton } from "@/components/feedback/loaders";
import { ErrorState } from "@/components/feedback/states";
import { FormLimits, showFormError, TextField } from "@/components/forms/fields";
import { PageHeader } from "@/components/layout/page";
import { changePasswordSchema } from "@/features/auth/schemas";
import { api, messageOf } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { useSession } from "@/lib/session";

interface SessionRow { id: string; ip: string | null; userAgent: string | null; startedAt: string; lastUsedAt: string; current: boolean }
function deviceName(agent: string | null) {
  if (!agent) return "Unknown device";
  const browser = /Edg\//.test(agent) ? "Edge" : /Firefox\//.test(agent) ? "Firefox" : /Chrome\//.test(agent) ? "Chrome" : /Safari\//.test(agent) ? "Safari" : "Browser";
  const system = /Windows/.test(agent) ? "Windows" : /Android/.test(agent) ? "Android" : /iPhone|iPad/.test(agent) ? "iOS" : /Mac OS/.test(agent) ? "macOS" : /Linux/.test(agent) ? "Linux" : "unknown system";
  return `${browser} on ${system}`;
}
function PasswordForm() {
  const client = useQueryClient();
  const { control, handleSubmit, setError, reset, formState } = useForm<z.infer<typeof changePasswordSchema>>({ resolver: zodResolver(changePasswordSchema), defaultValues: { currentPassword: "", password: "", confirm: "" } });
  const submit = handleSubmit(async (v) => {
    try {
      await api.post("/auth/change-password", { currentPassword: v.currentPassword, newPassword: v.password });
      toast.success("Password changed. Other devices were signed out.");
      reset();
      await client.invalidateQueries({ queryKey: ["sessions"] });
    } catch (error) {
      showFormError(error, setError, ["currentPassword"]);
    }
  });
  return (
    <FormLimits schema={changePasswordSchema}><form onSubmit={(e) => void submit(e)} noValidate className="space-y-4">
      <TextField control={control} required name="currentPassword" label="Current password" type="password" autoComplete="current-password" />
      <TextField control={control} required name="password" label="New password" type="password" autoComplete="new-password" hint="At least 10 characters, with a letter and a number" />
      <TextField control={control} required name="confirm" label="Confirm new password" type="password" autoComplete="new-password" />
      <LoadingButton type="submit" size="sm" loading={formState.isSubmitting}>Change password</LoadingButton>
    </form></FormLimits>
  );
}
function Sessions() {
  const client = useQueryClient();
  const { school } = useSession();
  const sessions = useQuery({ queryKey: ["sessions"], queryFn: () => api.get<SessionRow[]>("/auth/sessions") });
  const revoke = useMutation({ mutationFn: (id: string) => api.delete(`/auth/sessions/${id}`), onSuccess: () => client.invalidateQueries({ queryKey: ["sessions"] }), onError: (e) => toast.error(messageOf(e)) });
  if (sessions.isPending) return <FormSkeleton rows={2} />;
  if (sessions.error) return <ErrorState error={sessions.error} onRetry={() => void sessions.refetch()} />;
  return (
    <ul className="divide-y">
      {sessions.data.map((s) => (
        <li key={s.id} className="flex items-center justify-between gap-3 py-2.5 first:pt-0">
          <div className="min-w-0"><p className="text-sm font-medium">{deviceName(s.userAgent)}{s.current && <span className="ml-2 text-xs font-normal text-success">This device</span>}</p><p className="truncate text-xs text-muted-foreground">{s.ip} · last used {formatDateTime(s.lastUsedAt, school?.locale, school?.timezone)}</p></div>
          {!s.current && <LoadingButton variant="outline" size="sm" loading={revoke.isPending && revoke.variables === s.id} onClick={() => revoke.mutate(s.id)}>Sign out</LoadingButton>}
        </li>
      ))}
    </ul>
  );
}
export function AccountPage() {
  const { user } = useSession();
  return (
    <>
      <PageHeader title="Account and security" description={`${user.name}, ${user.email}`} />
      <div className="grid max-w-4xl gap-4 lg:grid-cols-2">
        <section className="rounded-lg border bg-card p-4"><h2 className="mb-3 text-sm font-semibold">Password</h2><PasswordForm /></section>
        <section className="rounded-lg border bg-card p-4"><h2 className="mb-3 text-sm font-semibold">Signed-in devices</h2><Sessions /></section>
      </div>
    </>
  );
}
