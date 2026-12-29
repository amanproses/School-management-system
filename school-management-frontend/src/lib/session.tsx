"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { createContext, use, useEffect, useMemo, type ReactNode } from "react";
import { AppLoader } from "@/components/feedback/loaders";
import { ErrorState } from "@/components/feedback/states";
import { api, ApiError } from "./api";

export type DashboardKind = "platform" | "school" | "principal" | "teacher" | "accountant" | "parent" | "student" | "staff";
export interface Profile {
  user: { id: string; name: string; email: string; phone: string | null; userType: "platform" | "staff" | "parent" | "student"; avatarFileId: string | null };
  roles: { id: string; code: string; name: string }[];
  permissions: string[];
  dashboard: DashboardKind;
  school: { id: string; name: string; code: string; logoFileId: string | null; brandColor: string; timezone: string; currency: string; locale: string; onboarded: boolean; subscription: { plan: string; status: string; endsOn: string; daysLeft: number; ended: boolean } | null } | null;
}
export interface Session extends Profile {
  can: (permission: string | readonly string[] | undefined) => boolean;
  signOut: () => Promise<void>;
}
const SessionContext = createContext<Session | null>(null);

/** With a list, any one permission is enough. No requirement means allowed. */
export function hasPermission(held: ReadonlySet<string>, required: string | readonly string[] | undefined) {
  if (!required) return true;
  return typeof required === "string" ? held.has(required) : required.some((p) => held.has(p));
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const client = useQueryClient();
  const { data, error, refetch } = useQuery({ queryKey: ["session"], queryFn: () => api.get<Profile>("/auth/me"), staleTime: 60_000, retry: false });
  const signedOut = error instanceof ApiError && error.status === 401;

  useEffect(() => {
    if (signedOut) router.replace("/login");
  }, [signedOut, router]);

  const session = useMemo<Session | null>(() => {
    if (!data) return null;
    const held = new Set(data.permissions);
    return {
      ...data,
      can: (p) => hasPermission(held, p),
      signOut: async () => {
        await api.post("/auth/logout");
        client.clear();
        // A full load drops every cached screen of the previous user.
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination
        window.location.assign("/login");
      },
    };
  }, [data, client]);

  if (session && !signedOut) return <SessionContext value={session}>{children}</SessionContext>;
  if (error && !signedOut) return <ErrorState error={error} onRetry={() => void refetch()} className="min-h-dvh" />;
  return <AppLoader />;
}
export function useSession() {
  const session = use(SessionContext);
  if (!session) throw new Error("useSession needs a SessionProvider");
  return session;
}
