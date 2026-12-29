"use client";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { KeyRound, Laptop, MonitorSmartphone, Smartphone } from "lucide-react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import type { z } from "zod";
import { FormSkeleton, LoadingButton } from "@/components/feedback/loaders";
import { ErrorState } from "@/components/feedback/states";
import { FormLimits, showFormError, TextField } from "@/components/forms/fields";
import { PageHeader } from "@/components/layout/page";
import { PersonMark } from "@/components/visual/person";
import { Panel } from "@/features/records/panels";
import { changePasswordSchema } from "@/features/auth/schemas";
import { api, messageOf } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { useSession } from "@/lib/session";
import { cn } from "@/lib/utils";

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
    <ul className="max-h-[30rem] divide-y overflow-y-auto pr-2">
      {sessions.data.map((s) => (
        <li key={s.id} className="flex items-center gap-3 py-3">
          <span aria-hidden className={cn("flex size-9 shrink-0 items-center justify-center rounded-lg", s.current ? "bg-success/12 text-success" : "bg-muted text-muted-foreground")}>{/Android|iPhone|iPad/.test(s.userAgent ?? "") ? <Smartphone className="size-4" /> : <Laptop className="size-4" />}</span>
          <div className="min-w-0 flex-1"><p className="text-sm font-medium">{deviceName(s.userAgent)}{s.current && <span className="ml-2 text-xs font-normal text-success">This device</span>}</p><p className="truncate text-xs text-muted-foreground">{s.ip} · last used {formatDateTime(s.lastUsedAt, school?.locale, school?.timezone)}</p></div>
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
      <PageHeader media={<PersonMark name={user.name} size="lg" />} title="Account and security" description={`${user.name}, ${user.email}`} />
      <div className="stagger grid items-start gap-4 lg:grid-cols-2">
        <Panel title="Password" icon={KeyRound}><div className="p-5"><PasswordForm /></div></Panel>
        <Panel title="Signed-in devices" icon={MonitorSmartphone}><div className="px-5 py-3"><Sessions /></div></Panel>
      </div>
    </>
  );
}
